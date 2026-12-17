import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

type Db = ReturnType<typeof make>;
const make = (url: string, max: number) => drizzle(postgres(url, { max, fetch_types: false }), { schema });

// On Node (local, Vercel, containers): one shared pool for the process.
const globalForDb = globalThis as unknown as { crmDb?: Db };
function nodeDb() {
  return (globalForDb.crmDb ??= make(process.env.DATABASE_URL ?? "postgres://crm:crm@localhost:5432/crm", 10));
}

// On Cloudflare Workers a connection cannot outlive the request that opened it, so each
// request gets its own client, connected through Hyperdrive (which does the real pooling).
const perRequest = new WeakMap<object, Db>();
function current(): Db {
  let cf: { ctx: object; env: { HYPERDRIVE?: { connectionString: string } } } | undefined;
  try {
    cf = getCloudflareContext() as unknown as typeof cf;
  } catch {
    // Not running on Cloudflare.
  }
  const url = cf?.env.HYPERDRIVE?.connectionString;
  if (!cf || !url) return nodeDb();
  let d = perRequest.get(cf.ctx);
  if (!d) perRequest.set(cf.ctx, (d = make(url, 5)));
  return d;
}

/** Use exactly like a Drizzle database. It resolves to the right connection for where the code runs. */
export const db = new Proxy({} as Db, {
  get: (_target, prop) => Reflect.get(current(), prop),
});
export { schema };
