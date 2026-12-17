"use server";

import { redirect } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession } from "@/lib/session";
import { audit, getOrCreateOrg } from "@/lib/org";

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Break-glass sign-in for the super admin, for when Microsoft 365 is not set up or unavailable. */
export async function passwordLogin(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const adminEmail = (process.env.SUPERADMIN_EMAIL || "").toLowerCase();
  const adminPassword = process.env.SUPERADMIN_PASSWORD || "";
  if (!adminEmail || !adminPassword || !same(email, adminEmail) || !same(password, adminPassword)) {
    redirect("/login?error=" + encodeURIComponent("That email and password don't match."));
  }
  const { org } = await getOrCreateOrg({});
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (!user) {
    [user] = await db
      .insert(schema.users)
      .values({ orgId: org.id, email, name: "Super admin", role: "admin" })
      .returning();
  } else if (user.role !== "admin" || !user.active) {
    await db.update(schema.users).set({ role: "admin", active: true }).where(eq(schema.users.id, user.id));
  }
  await audit(org.id, user.id, "superadmin.login", "Signed in with the super admin password");
  await createSession(user.id);
  redirect("/");
}
