import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decodeIdToken, exchangeCode, saveTokens } from "@/lib/microsoft";
import { createSession } from "@/lib/session";
import { audit, getOrCreateOrg } from "@/lib/org";

function fail(req: Request, msg: string) {
  return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(msg)}`, req.url));
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const err = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (err) return fail(req, err);
  const jar = await cookies();
  if (!code || !state || state !== jar.get("ms_state")?.value) return fail(req, "Sign-in expired. Try again.");
  jar.delete("ms_state");

  let tokens;
  try {
    tokens = await exchangeCode(code);
  } catch (e) {
    return fail(req, (e as Error).message);
  }
  if (!tokens.id_token) return fail(req, "Microsoft did not return an identity token.");
  const claims = decodeIdToken(tokens.id_token);
  const email = (claims.email || claims.preferred_username || "").toLowerCase();
  if (!email) return fail(req, "Your Microsoft account has no email address.");
  const tenantId = claims.tid;
  const domain = email.split("@")[1];

  const { org } = await getOrCreateOrg({ tenantId, domain });
  if (org.tenantId && org.tenantId !== tenantId) {
    return fail(req, "Use your TPM Williams Microsoft 365 account to sign in.");
  }

  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (user && !user.active) return fail(req, "Your CRM access is switched off. Ask a TPM Williams admin.");
  if (!user) {
    const [{ n }] = await db.select({ n: count() }).from(schema.users).where(eq(schema.users.orgId, org.id));
    // The very first person to sign in becomes the admin.
    [user] = await db
      .insert(schema.users)
      .values({
        orgId: org.id,
        email,
        name: claims.name || email,
        msOid: claims.oid,
        role: n === 0 ? "admin" : "member",
      })
      .returning();
    await audit(org.id, user.id, "user.joined", `${email} signed in for the first time${n === 0 ? " and became admin" : ""}`);
  }
  await db
    .update(schema.users)
    .set({ lastLoginAt: sql`now()`, msOid: claims.oid, name: claims.name || user.name })
    .where(eq(schema.users.id, user.id));
  await saveTokens(user.id, tokens);
  await createSession(user.id);
  return NextResponse.redirect(new URL("/", req.url));
}
