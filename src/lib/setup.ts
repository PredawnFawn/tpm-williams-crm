import { sql } from "drizzle-orm";
import { db } from "@/db";
import { MIGRATIONS } from "@/db/migrations.generated";

/**
 * Applies pending migrations from inside the app. It keeps the same bookkeeping table as
 * `drizzle-kit migrate`, so the two can be mixed on one database.
 */
export async function migrate(): Promise<string[]> {
  await db.execute(sql`create schema if not exists drizzle`);
  await db.execute(sql`create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`);
  const rows = await db.execute(sql`select coalesce(max(created_at), 0)::text as last from drizzle.__drizzle_migrations`);
  const last = Number((rows as unknown as { last: string }[])[0]?.last ?? 0);
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (m.when <= last) continue;
    await db.transaction(async (tx) => {
      for (const statement of m.statements) await tx.execute(sql.raw(statement));
      await tx.execute(sql`insert into drizzle.__drizzle_migrations (hash, created_at) values (${m.hash}, ${m.when})`);
    });
    applied.push(m.tag);
  }
  return applied;
}
