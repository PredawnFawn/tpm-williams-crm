import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decodeIdToken, exchangeCode, saveTokens } from "@/lib/microsoft";
import { decodeGoogleIdToken, googleExchangeCode, saveGoogleTokens } from "@/lib/google";
import { brand, isGoogle } from "@/lib/brand";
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
    tokens = isGoogle ? await googleExchangeCode(code) : await exchangeCode(code);
  } catch (e) {
    return fail(req, (e as Error).message);
  }
  if (!tokens.id_token) return fail(req, "The sign-in did not return an identity token.");
  const claims = isGoogle ? decodeGoogleIdToken(tokens.id_token) : decodeIdToken(tokens.id_token);
  const email = (claims.email || claims.preferred_username || "").toLowerCase();
  if (!email) return fail(req, "Your account has no email address.");
  if (isGoogle && String(claims.email_verified) === "false") return fail(req, "Your Google email address is not verified.");
  const domain = email.split("@")[1];
  // Microsoft: the Entra tenant. Google: the Workspace domain ("hd"), or the email domain for personal accounts.
  const tenantId = isGoogle ? claims.hd || domain : claims.tid;

  if (isGoogle && process.env.GOOGLE_WORKSPACE_DOMAIN && tenantId !== process.env.GOOGLE_WORKSPACE_DOMAIN) {
    return fail(req, `Use your ${process.env.GOOGLE_WORKSPACE_DOMAIN} Google account to sign in.`);
  }
  const { org } = await getOrCreateOrg({ tenantId, domain });
  if (org.tenantId && org.tenantId !== tenantId) {
    const known = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
    // People an admin added by hand may sign in from another domain (for example a freelancer).
    if (!known || !known.active) return fail(req, `Use your ${brand.name} ${isGoogle ? "Google" : "Microsoft 365"} account to sign in.`);
  }

  // ADMIN_EMAILS (comma-separated) are always admins, even if someone else signed in first.
  const named = (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map((x) => x.trim()).includes(email);
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (user && named && user.role !== "admin") {
    await db.update(schema.users).set({ role: "admin", active: true }).where(eq(schema.users.id, user.id));
    user = { ...user, role: "admin", active: true };
  }
  if (user && !user.active) return fail(req, "Your CRM access is switched off. Ask an admin.");
  if (!user) {
    const [{ n }] = await db.select({ n: count() }).from(schema.users).where(eq(schema.users.orgId, org.id));
    // The very first person to sign in becomes the admin.
    [user] = await db
      .insert(schema.users)
      .values({
        orgId: org.id,
        email,
        name: claims.name || email,
        msOid: isGoogle ? claims.sub : claims.oid,
        role: n === 0 || named ? "admin" : "member",
      })
      .returning();
    await audit(org.id, user.id, "user.joined", `${email} signed in for the first time${n === 0 || named ? " and became admin" : ""}`);
  }
  await db
    .update(schema.users)
    .set({ lastLoginAt: sql`now()`, msOid: isGoogle ? claims.sub : claims.oid, name: claims.name || user.name })
    .where(eq(schema.users.id, user.id));
  if (isGoogle) await saveGoogleTokens(user.id, tokens);
  else await saveTokens(user.id, tokens);
  await createSession(user.id);
  return NextResponse.redirect(new URL("/", req.url));
}
