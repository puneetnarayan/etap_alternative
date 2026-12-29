import { sanitizeProject, type Ecr, type ImccPanel, type LayoutItem, type ListKind, type PlantProject, type PmccPanel } from "@/core";
import type { Row } from "./db";

/**
 * The projects in the database (server side: src/server/plant.ts). A copy of what is stored is held here with its revision numbers. A change
 * is worked out against that copy and only the difference is sent; when somebody else was first, the new version is read and the change made again on it.
 */
type Op = Record<string, unknown> & { op: string };
interface Index { projects: { id: string; name: string; created_at: string }[]; ecrs: { id: string; project: string; name: string; rev: number; department: string; layout: boolean; design: number; at: string }[]; panels: { ecr: string; id: string; rev: number; at: string }[]; settings: { key: string; rev: number }[] }
interface EcrData { design: { auto: boolean; feeds: unknown; trafos: unknown; equipment?: unknown; rev: number } | null; panels: { id: string; kind: ListKind; tag: string; data: Record<string, unknown>; rev: number }[]; trafos: Record<string, string | null>[]; items?: (Omit<LayoutItem, "w" | "d" | "h" | "floor"> & Record<"w" | "d" | "h" | "floor", number | null>)[] }
interface Held { project: PlantProject; /** Revision by "ecr:id", "design:id", "ecr/panel". */ revs: Map<string, number>; count: number }

export class Problem extends Error { constructor(message: string, /** 0 = no answer. */ readonly status: number) { super(message); } }
/** True when trying again later can help. */
export const isTemporary = (e: unknown) => e instanceof Problem && (e.status === 0 || e.status === 401 || e.status >= 500);

export async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let r: Response;
  const text = JSON.stringify(body) ?? "";
  try { r = await fetch(url, { method, cache: "no-store", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: text, keepalive: text.length < 50_000 /* small ones are finished when the page closes */ }) }); } catch { throw new Problem("The database cannot be reached. Check the internet connection.", 0); }
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (r.ok) return j as T;
  throw new Problem(j?.error ?? (r.status === 413 ? "The list is too large to be stored (limit about 4 MB)." : `The server answered ${r.status}.`), r.status);
}
const send = (ops: Op[]) => call("/api/plant", "POST", { ops });
export interface Session { mode: "browser" | "database"; open?: boolean; error?: string; /** A reset link can be sent. */ reset?: boolean }

const held = new Map<string, Held>();
let basisRev = 0;
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
const dataOf = (p: PmccPanel | ImccPanel) => Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "id" && k !== "tag" && v !== undefined));
const designOf = (e: Ecr) => ({ auto: e.auto, feeds: e.feeds, trafos: e.trafos, equipment: e.equip ?? {} });

async function eachOf<T>(items: readonly T[], work: (x: T) => Promise<void>): Promise<void> {
  const rest = [...items];
  await Promise.all(Array.from({ length: 5 }, async () => { for (let x = rest.shift(); x !== undefined; x = rest.shift()) await work(x); }));
}
/** The revisions of a project as the index gives them; two that are equal hold the same data. */
function revsOf(i: Index, project: string): Map<string, number> {
  const m = new Map<string, number>(), ecrs = i.ecrs.filter((e) => e.project === project), ids = new Set(ecrs.map((e) => e.id));
  for (const e of ecrs) { m.set(`ecr:${e.id}`, e.rev); m.set(`design:${e.id}`, e.design); }
  for (const p of i.panels) if (ids.has(p.ecr)) m.set(`${p.ecr}/${p.id}`, p.rev);
  return m;
}
const sameRevs = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/** Reads what is new. Returns the projects that differ from the copy held here, and the numbers of all projects. */
async function pull(only?: string): Promise<{ rows: Row[]; ids: string[]; basis: number; library: number }> {
  const i = await call<Index>("/api/plant"), rows: Row[] = [];
  for (const p of i.projects) {
    if (only && p.id !== only) continue;
    const now = held.get(p.id), revs = revsOf(i, p.id);
    if (now && now.project.name === p.name && sameRevs(now.revs, revs)) continue;
    const list = i.ecrs.filter((e) => e.project === p.id), data = new Map<string, EcrData>();
    await eachOf(list, async (e) => { data.set(e.id, await call<EcrData>(`/api/plant?ecr=${e.id}`)); });
    // What was read may be newer than the index: the revisions go with the data.
    for (const e of list) { const d = data.get(e.id)!; revs.set(`design:${e.id}`, d.design?.rev ?? 0); for (const k of [...revs.keys()]) if (k.startsWith(`${e.id}/`)) revs.delete(k); for (const x of d.panels) revs.set(`${e.id}/${x.id}`, x.rev); }
    const of = (d: EcrData, kind: ListKind) => d.panels.filter((x) => x.kind === kind).map((x) => ({ ...x.data, id: x.id, tag: x.tag }));
    const times = [p.created_at, ...list.map((e) => e.at), ...i.panels.filter((x) => data.has(x.ecr)).map((x) => x.at)];
    const project = sanitizeProject({
      id: p.id, name: p.name, modifiedAt: times.reduce((a, b) => (a > b ? a : b)),
      ecrs: list.map((e) => { const d = data.get(e.id)!; return { id: e.id, name: e.name, auto: d.design?.auto, feeds: d.design?.feeds, trafos: d.design?.trafos, equip: d.design?.equipment, pmccs: of(d, "pmcc"), imccs: of(d, "imcc") }; }),
    });
    if (!project) continue;
    project.ecrs.forEach((e, n) => { e.shared = { department: list[n].department, layout: list[n].layout, trafos: data.get(e.id)!.trafos.map((t) => ({ tag: t.tag ?? "", type: t.type ?? "", rating: t.rating ?? "", feeds: t.feeds ?? "" })), items: (data.get(e.id)!.items ?? []).map((x) => ({ ...x, w: x.w ?? undefined, d: x.d ?? undefined, h: x.h ?? undefined, floor: x.floor ?? undefined })) }; });
    const count = (now?.count ?? 0) + 2; // not the next number: the store takes it over
    held.set(p.id, { project, revs, count });
    rows.push({ id: p.id, rev: count, project });
  }
  for (const id of [...held.keys()]) if ((!only || id === only) && !i.projects.some((p) => p.id === id)) held.delete(id);
  return { rows, ids: i.projects.map((p) => p.id), basis: i.settings.find((x) => x.key === "design-basis")?.rev ?? 0, library: i.settings.find((x) => x.key === "equipment-library")?.rev ?? 0 };
}
export const readNew = () => pull();
export const isHeld = (id: string) => held.has(id);

/** What has to be stored to get from `a` to `b`, and the revisions after it. */
function difference(a: PlantProject | undefined, b: PlantProject, old: Map<string, number>): { ops: Op[]; revs: Map<string, number> } {
  const ops: Op[] = [], revs = new Map(old), up = (k: string) => { const r = old.get(k) ?? 0; revs.set(k, r + 1); return r; };
  let position = Math.floor(Date.now() / 1000) - 1_700_000_000; // new panels come last
  if (!a) ops.push({ op: "project.add", id: b.id, name: b.name });
  else if (a.name !== b.name) { ops.push({ op: "project.rename", id: b.id, name: b.name }); for (const e of a.ecrs) up(`ecr:${e.id}`); }
  for (const e of a?.ecrs ?? []) if (!b.ecrs.some((x) => x.id === e.id)) { ops.push({ op: "ecr.remove", id: e.id }); for (const k of [...revs.keys()]) if (k === `ecr:${e.id}` || k === `design:${e.id}` || k.startsWith(`${e.id}/`)) revs.delete(k); }
  for (const e of b.ecrs) {
    const was = a?.ecrs.find((x) => x.id === e.id);
    if (!was) { ops.push({ op: "ecr.add", id: e.id, project: b.id, name: e.name }); revs.set(`ecr:${e.id}`, 1); revs.set(`design:${e.id}`, 0); }
    else if (was.name !== e.name) ops.push({ op: "ecr.rename", id: e.id, name: e.name, rev: (revs.get(`ecr:${e.id}`) ?? 0) }), revs.set(`ecr:${e.id}`, (revs.get(`ecr:${e.id}`) ?? 0) + 1);
    if (e !== was && canon(designOf(e)) !== canon(was ? designOf(was) : { auto: true, feeds: {}, trafos: {}, equipment: {} })) ops.push({ op: "design", ecr: e.id, ...designOf(e), rev: up(`design:${e.id}`) });
    for (const kind of ["pmcc", "imcc"] as const) {
      const now: (PmccPanel | ImccPanel)[] = kind === "pmcc" ? e.pmccs : e.imccs, before: (PmccPanel | ImccPanel)[] = (kind === "pmcc" ? was?.pmccs : was?.imccs) ?? [];
      for (const p of before) if (!now.some((x) => x.id === p.id)) { ops.push({ op: "panel.remove", ecr: e.id, id: p.id, rev: old.get(`${e.id}/${p.id}`) ?? 0 }); revs.delete(`${e.id}/${p.id}`); }
      for (const p of now) {
        const o = before.find((x) => x.id === p.id);
        if (o === p || (o && o.tag === p.tag && canon(dataOf(o)) === canon(dataOf(p)))) continue;
        ops.push({ op: "panel", ecr: e.id, id: p.id, kind, tag: p.tag, position: position++, data: dataOf(p), rev: up(`${e.id}/${p.id}`) });
      }
    }
  }
  return { ops, revs };
}
/** Load lists that somebody else changed since `was` and that `next` would replace with another version. */
function clashes(was: PlantProject | undefined, now: PlantProject, next: PlantProject) {
  const out: { ecr: string; id: string; tag: string }[] = [];
  for (const e of now.ecrs) for (const p of [...e.pmccs, ...e.imccs]) {
    const find = (x?: PlantProject) => { const y = x?.ecrs.find((z) => z.id === e.id); return [...(y?.pmccs ?? []), ...(y?.imccs ?? [])].find((z) => z.id === p.id); };
    const a = find(was), c = find(next);
    if (a && c && canon(a.list) !== canon(p.list) && canon(c.list) !== canon(p.list)) out.push({ ecr: e.id, id: p.id, tag: p.tag });
  }
  return out;
}
/** Same contract as `change` of db.ts. `ask`: another person changed the same list; true = keep the version made here. */
export async function change(id: string, f: (now: PlantProject | undefined) => PlantProject | null | undefined, ask: (tag: string) => boolean): Promise<Row | null> {
  let before: PlantProject | undefined;
  for (let turn = 0; ; turn++) {
    const h = held.get(id);
    let next = f(h?.project);
    if (next === undefined) return h ? { id, rev: h.count, project: h.project } : null;
    if (next === null) { if (h) await send([{ op: "project.remove", id }]); held.delete(id); return null; }
    const theirs = turn > 0 && h ? h.project : undefined;
    if (theirs) for (const c of clashes(before, theirs, next)) if (!ask(c.tag)) {
      const back = <T extends { id: string }>(l: T[], from: T[]) => l.map((x) => (x.id === c.id ? from.find((y) => y.id === c.id) ?? x : x));
      const e0 = theirs.ecrs.find((e) => e.id === c.ecr)!;
      next = { ...next, ecrs: next.ecrs.map((e) => (e.id === c.ecr ? { ...e, pmccs: back(e.pmccs, e0.pmccs), imccs: back(e.imccs, e0.imccs) } : e)) };
    }
    const d = difference(h?.project, next, h?.revs ?? new Map());
    const keep = () => { const count = (h?.count ?? 0) + 1; held.set(id, { project: next!, revs: d.revs, count }); return { id, rev: count, project: next! }; };
    if (!d.ops.length) return keep();
    try { await send(d.ops); return keep(); } catch (e) {
      if (!(e instanceof Problem) || e.status !== 409 || turn >= 5) throw e;
      before = h?.project;
      await pull(id);
      if (h && !held.has(id)) return null; // removed by someone else
    }
  }
}

/* ---- the design basis: one for all projects ---- */
export async function readBasis(): Promise<unknown> { const r = await call<{ data: unknown; rev: number } | null>("/api/plant?basis"); basisRev = r?.rev ?? 0; return r?.data ?? null; }
export const basisIsNew = (rev: number) => rev !== basisRev;
/** False: somebody else changed it first. */
export async function writeBasis(data: unknown): Promise<boolean> {
  try { await send([{ op: "settings", key: "design-basis", data, rev: basisRev }]); basisRev++; return true; } catch (e) { if (e instanceof Problem && e.status === 409) return false; throw e; }
}

/* ---- the equipment library: one for all projects (library/store.ts) ---- */
export const readLibrary = () => call<{ data: unknown; rev: number } | null>("/api/plant?library");
export const writeLibrary = (data: Record<string, unknown>, rev: number) => send([{ op: "settings", key: "equipment-library", data, rev }]);
