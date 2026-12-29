import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Query } from "../db";
import { OPS, Refused, applyOps, readEcr, readIndex, readSetting, type Op } from "../plant";
import { canReset, checkPassword, isLoggedIn, isToken, makeToken, openCookie, readSecret, sendLink, setPassword } from "../session";

/** Needs an empty Postgres that may be written: TEST_DATABASE_URL (a login that can create roles). Skipped without it. */
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("projects in the database", () => {
  const dbName = `opd_test_${Date.now()}`, admin = new Pool({ connectionString: url, max: 1 });
  let owner: Pool, app: Pool;
  const q = (p: Pool): Query => async (t, v) => (await p.query(t, v)).rows;
  /** As the service does it: with the rights of the app, all or nothing. */
  const run = async (...ops: Op[]) => { const c = await app.connect(); try { await c.query("begin"); await applyOps(async (t, v) => (await c.query(t, v)).rows, OPS.parse(ops)); await c.query("commit"); } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } };
  const status = (p: Promise<unknown>) => p.then(() => 200, (e) => (e instanceof Refused ? e.status : `${(e as { code?: string }).code}`));
  const project = randomUUID(), ecr = randomUUID(), layoutProject = randomUUID(), layoutEcr = randomUUID();
  const panel = (rev: number, data: Record<string, unknown> = { list: { sheet: [["a"]] } }): Op => ({ op: "panel", ecr, id: "p-1", kind: "pmcc", tag: "PMCC-01", position: 1, data, rev });

  beforeAll(async () => {
    await admin.query(`create database ${dbName}`);
    const at = (user?: string) => { const u = new URL(url!); u.pathname = `/${dbName}`; if (user) { u.username = user; u.password = "test-only"; } return u.toString(); };
    owner = new Pool({ connectionString: at(), max: 1 });
    await owner.query("do $$ begin create role power_app login password 'test-only'; exception when duplicate_object then null; end $$");
    for (const f of ["src/server/__tests__/layout-app.sql", "db/schema.sql", "db/schema.sql", "db/role.sql"]) await owner.query(readFileSync(f, "utf8")); // the schema twice: safe to run again
    await owner.query("insert into projects(id,name) values($1,'BHQ')", [layoutProject]);
    await owner.query("insert into ecrs(id,project_id,name,more) values($1,$2,'ECR1','{\"hasLayout\":true}')", [layoutEcr, layoutProject]);
    await owner.query("insert into equipment(ecr_id,kind,position,width,depth,tag,type,data) values($1,'transformers',1,4000,3000.5,'TR-01','PMCC / PCC transformer','{\"rating\":\"2500 kVA\",\"feeds\":\"P1\"}')", [layoutEcr]);
    app = new Pool({ connectionString: at("power_app"), max: 3 });
  });
  afterAll(async () => { await app?.end(); await owner?.end(); await admin.query(`drop database if exists ${dbName}`); await admin.end(); });

  it("stores a project with ECR, panel and design, and reads the same back", async () => {
    await run({ op: "project.add", id: project, name: "Plant A" }, { op: "ecr.add", id: ecr, project, name: "ECR-01" }, panel(0), { op: "design", ecr, auto: false, feeds: { "i-1:1": [null, "p-1"] }, trafos: { "p-1|433|T1": { tag: "TR-9" } }, equipment: { "p|p-1": { make: "M" } }, rev: 0 });
    const i = await readIndex(q(app)), d = await readEcr(q(app), ecr);
    expect(i.projects.map((p) => p.name).sort()).toEqual(["BHQ", "Plant A"]);
    expect(i.ecrs.find((e) => e.id === ecr)).toMatchObject({ rev: 1, design: 1, layout: false });
    expect(d.design).toEqual({ auto: false, feeds: { "i-1:1": [null, "p-1"] }, trafos: { "p-1|433|T1": { tag: "TR-9" } }, equipment: { "p|p-1": { make: "M" } }, rev: 1 });
    expect(d.panels).toEqual([{ id: "p-1", kind: "pmcc", tag: "PMCC-01", data: { list: { sheet: [["a"]] } }, rev: 1 }]);
  });
  it("a page from before the equipment data does not wipe it", async () => {
    await run({ op: "design", ecr, auto: false, feeds: {}, trafos: {}, rev: 1 });
    expect((await readEcr(q(app), ecr)).design).toEqual({ auto: false, feeds: {}, trafos: {}, equipment: { "p|p-1": { make: "M" } }, rev: 2 });
  });
  it("a second person cannot overwrite unseen, and a refused change leaves nothing behind", async () => {
    await run(panel(1, { list: null }));
    expect(await status(run({ op: "design", ecr, auto: true, feeds: {}, trafos: {}, rev: 2 }, panel(1)))).toBe(409);
    expect(await status(run(panel(0)))).toBe(409);
    const d = await readEcr(q(app), ecr);
    expect(d.design).toMatchObject({ auto: false, rev: 2 }); expect(d.panels[0]).toMatchObject({ data: { list: null }, rev: 2 });
    expect((await Promise.all([1, 2, 3].map((k) => status(run(panel(2, { k })))))).sort()).toEqual([200, 409, 409]); // at the same moment
  });
  it("a removed panel is hidden, kept, and can come back from a file", async () => {
    await run({ op: "panel.remove", ecr, id: "p-1", rev: 3 });
    expect((await readEcr(q(app), ecr)).panels).toEqual([]);
    expect((await q(owner)("select 1 from power.panels where id='p-1'")).length).toBe(1);
    await run(panel(0));
    expect((await readEcr(q(app), ecr)).panels[0].rev).toBe(1);
  });
  it("ECRs of the layout app: read, designed, but not renamed or removed here", async () => {
    expect((await readIndex(q(app))).ecrs.find((e) => e.id === layoutEcr)).toMatchObject({ layout: true });
    expect((await readEcr(q(app), layoutEcr)).trafos).toEqual([{ tag: "TR-01", type: "PMCC / PCC transformer", rating: "2500 kVA", feeds: "P1" }]);
    expect((await readEcr(q(app), layoutEcr)).items).toEqual([{ kind: "transformers", tag: "TR-01", type: "PMCC / PCC transformer", service: "", feeds: "P1", w: 4000, d: 3000.5, h: null, floor: null }]);
    for (const o of [{ op: "project.rename", id: layoutProject, name: "X" }, { op: "project.remove", id: layoutProject }, { op: "ecr.rename", id: layoutEcr, name: "X", rev: 1 }, { op: "ecr.remove", id: layoutEcr }] as Op[]) expect(await status(run(o))).toBe(400);
    await run({ op: "design", ecr: layoutEcr, auto: true, feeds: {}, trafos: {}, rev: 0 });
    expect(await q(owner)("select version, name, more from ecrs where id=$1", [layoutEcr])).toEqual([{ version: 1, name: "ECR1", more: { hasLayout: true } }]);
  });
  it("the login of the app has no right to change the layout data", async () => {
    for (const t of ["delete from equipment", "update equipment set tag='x'", "insert into cable_records(ecr_id,table_name,position,data) values(gen_random_uuid(),'x',1,'{}')", "update ecrs set settings='{}'", "update ecrs set more='{}'", "delete from ecrs", "delete from projects", "delete from power.panels", "drop table power.panels"]) expect(await status(app.query(t)), t).toBe("42501");
  });
  it("names: twice the same is refused; removing frees the name and hides the ECRs", async () => {
    expect(await status(run({ op: "project.add", id: randomUUID(), name: "plant a" }))).toBe(400);
    expect(await status(run({ op: "project.add", id: project, name: "Other" }))).toBe(409); // sent twice
    await run({ op: "project.rename", id: project, name: "Plant B" });
    await run({ op: "ecr.rename", id: ecr, name: "ECR-1A", rev: 2 }); // the project's name counts as a change of its ECRs
    await run({ op: "project.remove", id: project });
    const i = await readIndex(q(app));
    expect(i.projects.map((p) => p.name)).toEqual(["BHQ"]); expect(i.ecrs.map((e) => e.id)).toEqual([layoutEcr]); expect(i.panels).toEqual([]);
    expect(await status(run(panel(1)))).toBe(409);
    await run({ op: "project.add", id: randomUUID(), name: "Plant B" });
  });
  it("one design basis with a revision", async () => {
    const put = (rev: number, a: number): Op => ({ op: "settings", key: "design-basis", data: { a }, rev });
    await run(put(0, 1)); await run(put(1, 2));
    expect(await status(run(put(1, 3)))).toBe(409); expect(await status(run(put(0, 3)))).toBe(409);
    expect(await readSetting(q(app), "design-basis")).toEqual({ data: { a: 2 }, rev: 2 });
  });
  it("the equipment library is a setting of its own", async () => {
    const put = (rev: number, data: Record<string, unknown>): Op => ({ op: "settings", key: "equipment-library", data, rev }), before = await readSetting(q(app), "design-basis");
    await run(put(0, { entries: [], fields: [] })); expect(await status(run(put(0, { entries: [1] })))).toBe(409);
    expect(await readSetting(q(app), "equipment-library")).toEqual({ data: { entries: [], fields: [] }, rev: 1 }); expect(await readSetting(q(app), "design-basis")).toEqual(before);
  });
  it("wrong passwords: refused, then a wait; others are not held up", async () => {
    process.env.DATABASE_URL = "test"; process.env.APP_PASSWORD = "right-password"; const s = await readSecret(q(app));
    const from = (ip: string) => new Request("https://x.test/api/session", { headers: { "x-real-ip": ip } });
    for (let k = 0; k < 8; k++) expect(await checkPassword(from("1.1.1.1"), "no", q(app), s)).toBe("wrong");
    expect(await checkPassword(from("1.1.1.1"), "right-password", q(app), s)).toBe("wait");
    expect(await checkPassword(from("2.2.2.2"), "right-password", q(app), s)).toBe("ok");
    expect(await checkPassword(from("2.2.2.2"), " right-password\n", q(app), s)).toBe("ok"); expect(await checkPassword(from("2.2.2.2"), "right -password", q(app), s)).toBe("wrong");
    expect(JSON.stringify(await q(app)("select who from power.login_failures"))).not.toContain("1.1.1.1");
  });
  it("reset link: fixed address, limited, works once; the hash is stored; a new server setting counts again", async () => {
    Object.assign(process.env, { DATABASE_URL: "test", APP_PASSWORD: "right-password", RESEND_API_KEY: "k", RESET_EMAIL_FROM: "a@x.test", RESET_EMAIL_TO: "owner@x.test" });
    delete process.env.APP_URL; expect(canReset()).toBe(false); process.env.APP_URL = "https://app.test/"; expect(canReset()).toBe(true);
    const mails: { to: string[]; text: string }[] = [], post = (async (_u: string, i: RequestInit) => { mails.push(JSON.parse(i.body as string)); return new Response("{}"); }) as unknown as typeof fetch;
    const r = new Request("https://x.test/", { headers: { "x-real-ip": "3.3.3.3" } }), db = q(app), old = await readSecret(db);
    expect(await sendLink(db, old, post)).toBe("sent"); expect(await sendLink(db, old, post)).toBe("wait"); expect(mails.map((m) => m.to)).toEqual([["owner@x.test"]]);
    const token = /https:\/\/app\.test\/#reset=(\S+)/.exec(mails[0].text)![1];
    expect(isToken(token, old)).toBe(true); expect(isToken(token, old, Date.now() + 31 * 60_000)).toBe(false); expect(isToken(token.replace(/^\d/, "9"), old)).toBe(false);
    for (const x of [undefined, null, "", ".", "9999999999999", openCookie(r, old).split(/[=;]/)[1]]) expect(isToken(x, old)).toBe(false); // a session cookie is not a reset link
    const signedIn = new Request("https://x.test/", { headers: { cookie: openCookie(r, old) } }), now = await setPassword("chosen by link", old, db);
    expect(await readSecret(db)).toEqual(now); expect(isToken(token, now!)).toBe(false); expect(isLoggedIn(signedIn, old)).toBe(true); expect(isLoggedIn(signedIn, now!)).toBe(false);
    expect(await checkPassword(r, "chosen by link ", db, now!)).toBe("ok"); expect(await checkPassword(r, "right-password", db, now!)).toBe("wrong");
    expect(JSON.stringify(await db("select * from power.login"))).not.toMatch(/chosen|right-password/);
    const next = await setPassword("another one", now!, db); expect(next).not.toBeNull(); expect(await setPassword("too late", now!, db)).toBeNull(); expect(isToken(makeToken(now!), next!)).toBe(false);
    process.env.APP_PASSWORD = "newer-setting"; expect(await readSecret(db)).toEqual({ text: "newer-setting", hashed: false });
  });
});

describe("session", () => {
  it("only a signed cookie of the present password opens the data", () => {
    process.env.DATABASE_URL = "postgres://x"; process.env.APP_PASSWORD = "right-password";
    const S = (text: string) => ({ text, hashed: false }), s = S("right-password"), with_ = (c: string) => new Request("https://x.test/", { headers: { cookie: c } }), set = openCookie(with_(""), s), c = set.split(";")[0];
    expect(set).toMatch(/HttpOnly; SameSite=Lax; .*Secure/);
    expect(isLoggedIn(with_(`a=b; ${c}`), s)).toBe(true);
    expect(isLoggedIn(with_(""), s)).toBe(false);
    expect(isLoggedIn(with_(c.replace(/=\d/, "=9")), s)).toBe(false);
    expect(isLoggedIn(with_(c), s, Date.now() + 31 * 86_400_000)).toBe(false);
    expect(isLoggedIn(with_(c), S("other-password"))).toBe(false);
    process.env.APP_PASSWORD = ""; expect(isLoggedIn(with_(openCookie(with_(""), s).split(";")[0]), s)).toBe(false); // no password set up: closed
  });
});
