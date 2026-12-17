import "server-only";
import { and, eq, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { seesAll, type CurrentUser } from "./session";

/** Rows visible to this user: whole org for admins/managers, own rows for members. */
export function visible(user: CurrentUser, orgCol: PgColumn, ownerCol: PgColumn, ...extra: (SQL | undefined)[]) {
  const parts: (SQL | undefined)[] = [eq(orgCol, user.orgId), ...extra];
  if (!seesAll(user)) parts.push(eq(ownerCol, user.id));
  return and(...parts);
}
