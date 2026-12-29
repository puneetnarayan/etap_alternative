import { createHmac, timingSafeEqual } from "node:crypto";
import type { Query } from "./db";

/**
 * One shared password for the team (server setting APP_PASSWORD). A right password gives a signed cookie; another password or database makes
 * all cookies invalid. With DATABASE_URL and no password the data stays closed.
 */
const COOKIE = "opd_session", DAYS = 30, WINDOW = "15 minutes", MAX_WRONG = 8;
const env = () => ({ url: process.env.DATABASE_URL ?? "", password: process.env.APP_PASSWORD ?? "" });
export const hasDatabase = () => env().url !== "";
export const hasPassword = () => env().password.length >= 8;

const sign = (t: string) => createHmac("sha256", env().url).update(`${env().password}\n${t}`).digest("base64url");
const equal = (a: string, b: string) => { const h = (s: string) => createHmac("sha256", "compare").update(s).digest(); return timingSafeEqual(h(a), h(b)); };

export function isLoggedIn(r: Request, now = Date.now()): boolean {
  if (!hasDatabase() || !hasPassword()) return false;
  const v = (r.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? "";
  const [until, mark] = v.split(".");
  return !!mark && Number(until) > now && equal(mark, sign(until));
}
const cookie = (r: Request, value: string, seconds: number) => {
  const https = (r.headers.get("x-forwarded-proto") ?? new URL(r.url).protocol.replace(":", "")) === "https";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${https ? "; Secure" : ""}`;
};
export const openCookie = (r: Request, now = Date.now()) => { const until = String(now + DAYS * 86_400_000); return cookie(r, `${until}.${sign(until)}`, DAYS * 86_400); };
export const closeCookie = (r: Request) => cookie(r, "", 0);

/** Pages of other websites may not use the service. */
export const isForeign = (r: Request) => { const s = r.headers.get("sec-fetch-site"); return s !== null && s !== "same-origin" && s !== "none"; };

/** Checks the password. After too many wrong ones from an address, it has to wait. */
export async function checkPassword(r: Request, given: unknown, q: Query): Promise<"ok" | "wrong" | "wait"> {
  const who = createHmac("sha256", env().url).update(r.headers.get("x-real-ip") ?? r.headers.get("x-forwarded-for") ?? "?").digest("base64url").slice(0, 22);
  const [n] = await q(`select count(*)::int n from power.login_failures where who=$1 and at>now()-interval '${WINDOW}'`, [who]);
  if ((n.n as number) >= MAX_WRONG) return "wait";
  if (typeof given === "string" && (equal(given, env().password) || equal(given.trim(), env().password))) { // a copied password often has a space or line end
    await q("delete from power.login_failures where who=$1 or at<now()-interval '1 day'", [who]);
    return "ok";
  }
  await q("insert into power.login_failures(who) values($1)", [who]);
  return "wrong";
}
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
