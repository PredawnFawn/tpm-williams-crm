import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { brand } from "@/lib/brand";
import { DEFAULT_SETTINGS } from "./settings";
import { graphApp } from "./microsoft";

export async function getOrCreateOrg(opts: { tenantId?: string | null; domain?: string | null }) {
  if (opts.tenantId) {
    const byTenant = await db.query.organizations.findFirst({
      where: eq(schema.organizations.tenantId, opts.tenantId),
    });
    if (byTenant) return { org: byTenant, created: false };
  }
  // Single-company deployment: there is exactly one organization.
  const first = await db.query.organizations.findFirst({ orderBy: asc(schema.organizations.createdAt) });
  if (first) {
    if (!first.tenantId && opts.tenantId) {
      await db
        .update(schema.organizations)
        .set({ tenantId: opts.tenantId, primaryDomain: opts.domain ?? first.primaryDomain })
        .where(eq(schema.organizations.id, first.id));
    }
    return { org: first, created: false };
  }
  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: brand.name,
      tenantId: opts.tenantId ?? null,
      primaryDomain: opts.domain ?? null,
      settings: DEFAULT_SETTINGS,
    })
    .returning();
  return { org, created: true };
}

export async function audit(orgId: string, actorId: string | null, action: string, detail?: string) {
  await db.insert(schema.auditLog).values({ orgId, actorId, action, detail });
}

type GraphUser = {
  id: string;
  displayName: string | null;
  mail: string | null;
  userPrincipalName: string;
  jobTitle: string | null;
  department: string | null;
  accountEnabled: boolean | null;
};

/**
 * Pull every account in the Microsoft 365 organization into the CRM.
 * New people join as members; existing people keep their CRM role.
 * People disabled in Microsoft 365 are deactivated here too.
 */
export async function syncOrganizationUsers(orgId: string, tenantId: string) {
  let url: string | undefined =
    "/users?$select=id,displayName,mail,userPrincipalName,jobTitle,department,accountEnabled,userType&$filter=userType eq 'Member'&$top=999";
  let added = 0,
    updated = 0,
    deactivated = 0;
  while (url) {
    const page: { value: GraphUser[]; "@odata.nextLink"?: string } = await graphApp(tenantId, url);
    for (const u of page.value) {
      const email = (u.mail || u.userPrincipalName).toLowerCase();
      if (email.includes("#ext#")) continue;
      const existing = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
      const active = u.accountEnabled !== false;
      if (existing) {
        if (existing.active && !active) deactivated++;
        await db
          .update(schema.users)
          .set({
            msOid: u.id,
            name: u.displayName || existing.name,
            jobTitle: u.jobTitle,
            department: u.department,
            // Disabled in Microsoft 365 => disabled here. Otherwise keep the admin's CRM access choice.
            active: active ? existing.active : false,
          })
          .where(eq(schema.users.id, existing.id));
        updated++;
      } else {
        await db.insert(schema.users).values({
          orgId,
          msOid: u.id,
          email,
          name: u.displayName || email,
          jobTitle: u.jobTitle,
          department: u.department,
          role: "member",
          active,
        });
        added++;
      }
    }
    url = page["@odata.nextLink"];
  }
  await db
    .update(schema.organizations)
    .set({ lastUserSyncAt: sql`now()` })
    .where(eq(schema.organizations.id, orgId));
  return { added, updated, deactivated };
}
