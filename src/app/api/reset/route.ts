import { query } from "@/server/db";
import { MIN_PASSWORD, canReset, isForeign, isToken, json, openCookie, readSecret, sendLink, setPassword } from "@/server/session";

/** Without `token`: sends a reset link to the address in the server settings. With `token` (from the link) and `password`: sets the new password and logs in. */
export async function POST(r: Request) {
  if (isForeign(r)) return json({ error: "Requests from other websites are not accepted." }, 403);
  if (!canReset()) return json({ error: "The reset link is not set up on the server." }, 503);
  const b = (await r.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  try {
    const s = await readSecret(query);
    if (b?.token === undefined) {
      const a = await sendLink(query, s);
      return a === "sent" ? json({ sent: true }) : a === "wait" ? json({ error: "A link was sent a short time ago. Look in the mailbox (also in spam), or try again later." }, 429) : json({ error: "The email could not be sent. Try again later." }, 502);
    }
    const old = { error: "This link was used already or is older than 30 minutes. Ask for a new one." };
    if (!isToken(b.token, s)) return json(old, 410);
    const password = typeof b.password === "string" ? b.password.trim() : "";
    if (password.length < MIN_PASSWORD || password.length > 200) return json({ error: `The password needs at least ${MIN_PASSWORD} characters.` }, 400);
    const now = await setPassword(password, s, query);
    return now ? json({ open: true }, 200, { "Set-Cookie": openCookie(r, now) }) : json(old, 410);
  } catch (e) { console.error(e); return json({ error: "The database did not answer. Try again." }, 503); }
}
