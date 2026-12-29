import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Query } from "./db";

/**
 * One shared password for the team: the server setting APP_PASSWORD, or the one chosen with a reset link (power.login, only its hash). A new
 * APP_PASSWORD is newer than a reset and counts again. A right password gives a signed cookie; another password or database makes all cookies
 * and reset links invalid. With DATABASE_URL and no APP_PASSWORD the data stays closed.
 */
const COOKIE = "opd_session", DAYS = 30, WINDOW = "15 minutes", MAX_WRONG = 8, LINK_MINUTES = 30, MAX_LINKS = 5;
export const MIN_PASSWORD = 8;
const env = () => ({ url: process.env.DATABASE_URL ?? "", password: process.env.APP_PASSWORD ?? "" });
export const hasDatabase = () => env().url !== "";
export const hasPassword = () => env().password.length >= MIN_PASSWORD;

const mac = (text: string) => createHmac("sha256", env().url).update(text).digest("base64url");
const equal = (a: string, b: string) => { const h = (s: string) => createHmac("sha256", "compare").update(s).digest(); return timingSafeEqual(h(a), h(b)); };
const hashOf = (password: string, salt: string) => new Promise<string>((ok, no) => scrypt(password, salt, 32, (e, k) => (e ? no(e) : ok(k.toString("base64url")))));

/** What the present password is known by: "salt.hash" after a reset, else the server setting itself. */
export interface Secret { text: string; hashed: boolean }
export async function readSecret(q: Query): Promise<Secret> {
  const [x] = await q("select hash, setting from power.login where id=1");
  return x && equal(x.setting as string, mac(`setting\n${env().password}`)) ? { text: x.hash as string, hashed: true } : { text: env().password, hashed: false };
}
async function matches(given: string, s: Secret): Promise<boolean> {
  if (!s.hashed) return equal(given, s.text);
  const [salt, hash] = s.text.split(".");
  return equal(await hashOf(given, salt), hash);
}

const sign = (t: string, s: Secret) => mac(`${s.text}\n${t}`);
export function isLoggedIn(r: Request, s: Secret, now = Date.now()): boolean {
  if (!hasDatabase() || !hasPassword()) return false;
  const v = (r.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? "";
  const [until, mark] = v.split(".");
  return !!mark && Number(until) > now && equal(mark, sign(until, s));
}
const cookie = (r: Request, value: string, seconds: number) => {
  const https = (r.headers.get("x-forwarded-proto") ?? new URL(r.url).protocol.replace(":", "")) === "https";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${https ? "; Secure" : ""}`;
};
export const openCookie = (r: Request, s: Secret, now = Date.now()) => { const until = String(now + DAYS * 86_400_000); return cookie(r, `${until}.${sign(until, s)}`, DAYS * 86_400); };
export const closeCookie = (r: Request) => cookie(r, "", 0);

/** Pages of other websites may not use the service. */
export const isForeign = (r: Request) => { const s = r.headers.get("sec-fetch-site"); return s !== null && s !== "same-origin" && s !== "none"; };

/** Checks the password. After too many wrong ones from an address, it has to wait. */
export async function checkPassword(r: Request, given: unknown, q: Query, s: Secret): Promise<"ok" | "wrong" | "wait"> {
  const who = mac(r.headers.get("x-real-ip") ?? r.headers.get("x-forwarded-for") ?? "?").slice(0, 22);
  const [n] = await q(`select count(*)::int n from power.login_failures where who=$1 and at>now()-interval '${WINDOW}'`, [who]);
  if ((n.n as number) >= MAX_WRONG) return "wait";
  if (typeof given === "string" && given.length <= 500 && ((await matches(given, s)) || (given !== given.trim() && (await matches(given.trim(), s))))) { // a copied password often has a space or line end
    await q("delete from power.login_failures where who=$1 or at<now()-interval '1 day'", [who]);
    return "ok";
  }
  await q("insert into power.login_failures(who) values($1)", [who]);
  return "wrong";
}

/* ---- reset link ---- */
const mail = () => ({ key: process.env.RESEND_API_KEY ?? "", from: process.env.RESET_EMAIL_FROM ?? "", to: process.env.RESET_EMAIL_TO ?? "", app: (process.env.APP_URL ?? "").replace(/\/+$/, "") });
/** The address and the web address are server settings: nobody can have the link sent elsewhere or point it to another website. */
export const canReset = () => hasDatabase() && hasPassword() && Object.values(mail()).every(Boolean);

const linkMark = (until: string, s: Secret) => sign(`reset\n${until}`, s);
/** Works for 30 minutes and once: the mark is made with the present password. */
export const makeToken = (s: Secret, now = Date.now()) => { const until = String(now + LINK_MINUTES * 60_000); return `${until}.${linkMark(until, s)}`; };
export function isToken(token: unknown, s: Secret, now = Date.now()): boolean {
  const [until, mark] = typeof token === "string" ? token.split(".") : [];
  return !!mark && Number(until) > now && equal(mark, linkMark(until, s));
}
/** Sends the link to the fixed address. At most one a minute and five an hour, for everybody together. */
export async function sendLink(q: Query, s: Secret, send: typeof fetch = fetch): Promise<"sent" | "wait" | "failed"> {
  const [n] = await q("select count(*)::int as in_hour, count(*) filter (where at>now()-interval '1 minute')::int as in_minute from power.login_failures where who='reset-link' and at>now()-interval '1 hour'");
  if ((n.in_hour as number) >= MAX_LINKS || (n.in_minute as number) > 0) return "wait";
  await q("insert into power.login_failures(who) values('reset-link')");
  const m = mail(), link = `${m.app}/#reset=${makeToken(s)}`; // after #: not sent to a server, so in no log
  const text = `Someone asked for a new password for Open Power Design.\n\nChoose it here (works once, for ${LINK_MINUTES} minutes):\n${link}\n\nA new password logs everyone out. If it was not you, do nothing: the present password stays.`;
  const html = `<p>Someone asked for a new password for Open Power Design.</p><p><a href="${link}">Choose a new password</a> (works once, for ${LINK_MINUTES} minutes)</p><p>A new password logs everyone out. If it was not you, do nothing: the present password stays.</p>`;
  try {
    const a = await send("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${m.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: m.from, to: [m.to], subject: "Open Power Design: new password", text, html }), signal: AbortSignal.timeout(10_000) });
    if (a.ok) return "sent";
    console.error("Reset link not sent:", a.status, (await a.text()).slice(0, 300));
  } catch (e) { console.error("Reset link not sent:", (e as Error).message); }
  return "failed";
}
/** Stores the new password (its hash). Null: another link was used in the meantime. */
export async function setPassword(password: string, old: Secret, q: Query): Promise<Secret | null> {
  const salt = randomBytes(16).toString("base64url"), text = `${salt}.${await hashOf(password, salt)}`;
  const done = await q("insert into power.login as l(id,hash,setting) values(1,$1,$2) on conflict(id) do update set hash=excluded.hash, setting=excluded.setting, updated_at=now() where not $3 or l.hash=$4 returning id",
    [text, mac(`setting\n${env().password}`), old.hashed, old.text]);
  return done.length ? { text, hashed: true } : null;
}
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
