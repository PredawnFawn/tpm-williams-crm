"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin, requireUser } from "@/lib/session";
import { audit, syncOrganizationUsers } from "@/lib/org";
import { withDefaults } from "@/lib/settings";
import { postToTeams } from "@/lib/microsoft";
import type { OrgSettings } from "@/db/schema";

const msg = (kind: "ok" | "error", text: string) => redirect(`/admin?${kind}=${encodeURIComponent(text)}`);

async function saveSettings(orgId: string, patch: Partial<OrgSettings>, current: OrgSettings) {
  await db.update(schema.organizations).set({ settings: { ...current, ...patch } }).where(eq(schema.organizations.id, orgId));
}

export async function syncUsersNow() {
  const admin = await requireAdmin();
  if (!admin.org.tenantId || !admin.org.adminConsentAt) msg("error", "Connect the Microsoft 365 organization first.");
  let r;
  try {
    r = await syncOrganizationUsers(admin.orgId, admin.org.tenantId!);
  } catch (e) {
    msg("error", (e as Error).message);
  }
  await audit(admin.orgId, admin.id, "users.synced", `${r!.added} added, ${r!.updated} updated, ${r!.deactivated} deactivated`);
  msg("ok", `${r!.added} accounts added, ${r!.updated} updated, ${r!.deactivated} deactivated.`);
}

export async function setUserRole(userId: string, f: FormData) {
  const admin = await requireAdmin();
  const role = String(f.get("role")) as "admin" | "manager" | "member";
  if (!["admin", "manager", "member"].includes(role)) return;
  const target = await db.query.users.findFirst({ where: and(eq(schema.users.id, userId), eq(schema.users.orgId, admin.orgId)) });
  if (!target) return;
  if (target.role === "admin" && role !== "admin") {
    const [{ n }] = await db.select({ n: count() }).from(schema.users).where(and(eq(schema.users.orgId, admin.orgId), eq(schema.users.role, "admin"), eq(schema.users.active, true)));
    if (n <= 1) msg("error", "Keep at least one admin.");
  }
  await db.update(schema.users).set({ role }).where(eq(schema.users.id, userId));
  await audit(admin.orgId, admin.id, "user.role", `${target.email} → ${role}`);
  revalidatePath("/admin");
}

export async function setUserActive(userId: string, active: boolean) {
  const admin = await requireAdmin();
  if (userId === admin.id && !active) msg("error", "You can't switch off your own access.");
  const target = await db.query.users.findFirst({ where: and(eq(schema.users.id, userId), eq(schema.users.orgId, admin.orgId)) });
  if (!target) return;
  await db.update(schema.users).set({ active }).where(eq(schema.users.id, userId));
  await audit(admin.orgId, admin.id, active ? "user.enabled" : "user.disabled", target.email);
  revalidatePath("/admin");
}

export async function inviteUser(f: FormData) {
  const admin = await requireAdmin();
  const email = String(f.get("email") || "").trim().toLowerCase();
  const name = String(f.get("name") || "").trim() || email;
  if (!email.includes("@")) msg("error", "Enter a valid email.");
  const exists = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (exists) msg("error", "That person is already in the CRM.");
  await db.insert(schema.users).values({ orgId: admin.orgId, email, name, role: (String(f.get("role")) as "member") || "member" });
  await audit(admin.orgId, admin.id, "user.added", email);
  msg("ok", `${email} can now sign in with Microsoft.`);
}

export async function saveIntegrations(f: FormData) {
  const admin = await requireAdmin();
  const s = withDefaults(admin.org.settings);
  const on = (k: string) => f.get(k) === "on";
  const webhook = String(f.get("teamsWebhookUrl") || "").trim();
  if (webhook && !/^https:\/\/[^\s]+$/.test(webhook)) msg("error", "The Teams webhook must be an https:// link.");
  await saveSettings(admin.orgId, {
    integrations: { outlookMail: on("outlookMail"), outlookCalendar: on("outlookCalendar"), outlookContacts: on("outlookContacts"), teams: on("teams"), oneDrive: on("oneDrive") },
    teamsWebhookUrl: webhook || undefined,
  }, s);
  await audit(admin.orgId, admin.id, "integrations.saved");
  msg("ok", "Integrations saved for everyone.");
}

export async function testTeams() {
  const admin = await requireAdmin();
  const s = withDefaults(admin.org.settings);
  const ok = await postToTeams(s.teamsWebhookUrl, "TPM Williams CRM is connected", `Test message sent by ${admin.name}. Daily digests and alerts will appear here.`, process.env.APP_URL);
  msg(ok ? "ok" : "error", ok ? "Test message posted to Teams." : "Teams did not accept the message. Check the webhook link.");
}

export async function saveGeneral(f: FormData) {
  const admin = await requireAdmin();
  const s = withDefaults(admin.org.settings);
  const name = String(f.get("name") || "").trim() || admin.org.name;
  const currency = String(f.get("currency") || s.currency).toUpperCase().slice(0, 3);
  try {
    new Intl.NumberFormat("en", { style: "currency", currency });
  } catch {
    msg("error", "Use a 3-letter currency code such as USD, AED or GBP.");
  }
  await db.update(schema.organizations).set({ name }).where(eq(schema.organizations.id, admin.orgId));
  await saveSettings(admin.orgId, {
    currency,
    staleDays: Math.min(365, Math.max(1, Number(f.get("staleDays")) || s.staleDays)),
    autopilotHour: Math.min(23, Math.max(0, Number(f.get("autopilotHour")) || 0)),
    aiModel: String(f.get("aiModel") || s.aiModel).trim(),
  }, s);
  await audit(admin.orgId, admin.id, "settings.saved");
  msg("ok", "Settings saved.");
}

export async function saveStages(f: FormData) {
  const admin = await requireAdmin();
  const s = withDefaults(admin.org.settings);
  const labels = f.getAll("label").map(String);
  const keys = f.getAll("key").map(String);
  const probs = f.getAll("probability").map(Number);
  const kinds = f.getAll("kind").map(String);
  const stages: OrgSettings["stages"] = [];
  labels.forEach((label, i) => {
    label = label.trim();
    if (!label) return;
    const key = keys[i] || label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || `stage_${i}`;
    if (stages.some((x) => x.key === key)) return;
    const kind = (["open", "won", "lost"].includes(kinds[i]) ? kinds[i] : "open") as "open" | "won" | "lost";
    stages.push({ key, label, kind, probability: kind === "won" ? 100 : kind === "lost" ? 0 : Math.min(100, Math.max(0, probs[i] || 0)) });
  });
  if (!stages.some((x) => x.kind === "open") || stages.filter((x) => x.kind === "won").length !== 1 || stages.filter((x) => x.kind === "lost").length !== 1) {
    msg("error", "Keep at least one open stage, exactly one Won stage and exactly one Lost stage.");
  }
  // Deals sitting in a removed stage go to the first open stage, so none disappear from the board.
  const removed = s.stages.filter((x) => !stages.some((y) => y.key === x.key)).map((x) => x.key);
  for (const key of removed) {
    await db.update(schema.deals).set({ stage: stages.find((x) => x.kind === "open")!.key }).where(and(eq(schema.deals.orgId, admin.orgId), eq(schema.deals.stage, key)));
  }
  await saveSettings(admin.orgId, { stages }, s);
  await audit(admin.orgId, admin.id, "stages.saved", stages.map((x) => x.label).join(" → "));
  msg("ok", "Deal stages saved.");
}

/** Personal token for the Claude (MCP) connection. Shown once; only its hash is stored. */
export async function createToken(f: FormData) {
  const user = await requireUser();
  const token = `tpmw_${randomBytes(32).toString("base64url")}`;
  await db.insert(schema.apiTokens).values({
    orgId: user.orgId,
    userId: user.id,
    name: String(f.get("name") || "Claude").trim().slice(0, 60) || "Claude",
    tokenHash: createHash("sha256").update(token).digest("hex"),
  });
  await audit(user.orgId, user.id, "token.created");
  return token;
}

export async function revokeToken(id: string) {
  const user = await requireUser();
  await db.delete(schema.apiTokens).where(and(eq(schema.apiTokens.id, id), user.role === "admin" ? eq(schema.apiTokens.orgId, user.orgId) : eq(schema.apiTokens.userId, user.id)));
  await audit(user.orgId, user.id, "token.revoked");
  revalidatePath("/admin");
}
