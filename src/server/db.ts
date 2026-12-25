import { Pool, type PoolClient } from "pg";

/** Neon Postgres. The connection string is a server setting (DATABASE_URL) and never reaches the browser. */
export type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;

let pool: Pool | undefined;
const getPool = () => {
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10_000 });
    pool.on("error", (e) => console.error("Database connection closed:", e.message)); // an idle connection that Neon closed
  }
  return pool;
};
const on = (c: Pool | PoolClient): Query => async (text, values) => (await c.query(text, values)).rows as Record<string, unknown>[];
export const query: Query = (text, values) => on(getPool())(text, values);

/** All or nothing. */
export async function transaction<T>(work: (q: Query) => Promise<T>): Promise<T> {
  const c = await getPool().connect();
  let broken: Error | undefined;
  try {
    await c.query("begin");
    const r = await work(on(c));
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch((x: Error) => { broken = x; });
    throw e;
  } finally { c.release(broken); }
}
