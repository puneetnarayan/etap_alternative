import { query, transaction } from "@/server/db";
import { OPS, Refused, applyOps, readEcr, readIndex, readSetting } from "@/server/plant";
import { hasDatabase, hasPassword, isForeign, isLoggedIn, json, readSecret } from "@/server/session";

/** The projects in the database: only with the password, only from this app. */
async function refuse(r: Request) {
  if (isForeign(r)) return json({ error: "Requests from other websites are not accepted." }, 403);
  if (!hasDatabase()) return json({ error: "No database is set up." }, 503);
  if (hasPassword() && r.headers.has("cookie")) try { if (isLoggedIn(r, await readSecret(query))) return null; } catch (e) { return failed(e); }
  return json({ error: "Log in first." }, 401);
}
const failed = (e: unknown) => {
  if (e instanceof Refused) return json({ error: e.message }, e.status);
  console.error(e);
  return json({ error: "The database did not answer." }, 503);
};
export async function GET(r: Request) {
  const no = await refuse(r);
  if (no) return no;
  const p = new URL(r.url).searchParams, ecr = p.get("ecr");
  try {
    if (ecr !== null) return /^[0-9a-f-]{36}$/i.test(ecr) ? json(await readEcr(query, ecr)) : json({ error: "Unknown ECR." }, 400);
    if (p.has("basis")) return json(await readSetting(query, "design-basis"));
    if (p.has("library")) return json(await readSetting(query, "equipment-library"));
    return json(await readIndex(query));
  } catch (e) { return failed(e); }
}
export async function POST(r: Request) {
  const no = await refuse(r);
  if (no) return no;
  const ops = OPS.safeParse(((await r.json().catch(() => null)) as { ops?: unknown } | null)?.ops);
  if (!ops.success) return json({ error: "The change could not be read." }, 400);
  try { await transaction((q) => applyOps(q, ops.data)); return json({ ok: true }); } catch (e) { return failed(e); }
}
