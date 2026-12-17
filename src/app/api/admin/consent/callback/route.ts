import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/session";
import { audit, syncOrganizationUsers } from "@/lib/org";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(new URL(`/admin?${q}`, req.url));
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.redirect(new URL("/", req.url));

  const jar = await cookies();
  if (url.searchParams.get("state") !== jar.get("consent_state")?.value) return back("error=Consent%20expired.%20Try%20again.");
  jar.delete("consent_state");

  const error = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (error) return back(`error=${encodeURIComponent(error)}`);
  const tenant = url.searchParams.get("tenant");
  if (url.searchParams.get("admin_consent")?.toLowerCase() !== "true" || !tenant) {
    return back("error=Admin%20consent%20was%20not%20granted.");
  }
  if (user.org.tenantId && user.org.tenantId !== tenant) {
    return back("error=That%20is%20a%20different%20Microsoft%20365%20organization.");
  }

  await db
    .update(schema.organizations)
    .set({ tenantId: tenant, adminConsentAt: sql`now()` })
    .where(eq(schema.organizations.id, user.orgId));
  await audit(user.orgId, user.id, "org.connected", `Microsoft 365 tenant ${tenant} connected with admin consent`);

  try {
    const r = await syncOrganizationUsers(user.orgId, tenant);
    await audit(user.orgId, user.id, "users.synced", `${r.added} added, ${r.updated} updated, ${r.deactivated} deactivated`);
    return back(`ok=${encodeURIComponent(`Organization connected. ${r.added} accounts added, ${r.updated} updated.`)}`);
  } catch (e) {
    return back(`error=${encodeURIComponent("Connected, but user sync failed: " + (e as Error).message)}`);
  }
}
