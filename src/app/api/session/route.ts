import { query } from "@/server/db";
import { canReset, checkPassword, closeCookie, hasDatabase, hasPassword, isForeign, isLoggedIn, json, openCookie, readSecret } from "@/server/session";

/** `mode` "browser": no database is set up here (own copy of the app, preview), so the projects stay in the browser. */
export async function GET(r: Request) {
  if (!hasDatabase()) return json({ mode: "browser" });
  if (!hasPassword()) return json({ mode: "database", open: false, error: "No password is set up on the server (APP_PASSWORD, at least 8 characters)." });
  try { return json({ mode: "database", open: isLoggedIn(r, await readSecret(query)), reset: canReset() }); } catch (e) { console.error(e); return json({ mode: "database", open: false, error: "The database did not answer." }); } // says so before the password is typed
}
export async function POST(r: Request) {
  if (isForeign(r)) return json({ error: "Requests from other websites are not accepted." }, 403);
  if (!hasDatabase() || !hasPassword()) return json({ error: "The login is not set up on the server." }, 503);
  const b = (await r.json().catch(() => null)) as { password?: unknown } | null;
  try {
    const s = await readSecret(query), a = await checkPassword(r, b?.password, query, s);
    if (a === "wait") return json({ error: "Too many wrong passwords. Try again in 15 minutes." }, 429);
    return a === "ok" ? json({ open: true }, 200, { "Set-Cookie": openCookie(r, s) }) : json({ error: "This password is not right." }, 401);
  } catch (e) { console.error(e); return json({ error: "The database did not answer. Try again." }, 503); }
}
export async function DELETE(r: Request) {
  return isForeign(r) ? json({ error: "Requests from other websites are not accepted." }, 403) : json({ open: false }, 200, { "Set-Cookie": closeCookie(r) });
}
