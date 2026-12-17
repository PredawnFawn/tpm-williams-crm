"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { withDefaults, stageLabel, stageProbability } from "@/lib/settings";
import { graph } from "@/lib/microsoft";
import { isCurrency, type Currency } from "@/lib/format";

const { deals, contacts, companies, tasks } = schema;

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return v === null || String(v).trim() === "" ? null : String(v).trim();
};

const cur = (f: FormData, fallback: Currency): Currency => {
  const v = f.get("currency");
  return isCurrency(v) ? v : fallback;
};

export async function createDeal(f: FormData) {
  const u = await requireUser();
  const st = withDefaults(u.org.settings);
  const stage = s(f, "stage") ?? st.stages[0].key;
  const [row] = await db.insert(deals).values({
    orgId: u.orgId,
    ownerId: u.id,
    title: s(f, "title") ?? "Untitled deal",
    stage,
    priority: (s(f, "priority") as "P2") ?? "P2",
    value: s(f, "value"),
    currency: cur(f, st.currency),
    probability: stageProbability(st, stage),
    closeDate: s(f, "closeDate"),
    companyId: s(f, "companyId"),
    contactId: s(f, "contactId"),
    source: s(f, "source"),
    region: s(f, "region"),
  }).returning();
  revalidatePath("/", "layout");
  redirect(`/deals/${row.id}`);
}

export async function updateDeal(f: FormData) {
  const u = await requireUser();
  const st = withDefaults(u.org.settings);
  const id = String(f.get("id"));
  const before = await db.query.deals.findFirst({ where: visible(u, deals.orgId, deals.ownerId, eq(deals.id, id)) });
  if (!before) return;
  const stage = s(f, "stage") ?? before.stage;
  const patch = {
    title: s(f, "title") ?? before.title,
    stage,
    priority: (s(f, "priority") as "P1") ?? before.priority,
    value: s(f, "value"),
    currency: cur(f, before.currency),
    probability: f.get("probability") ? Number(f.get("probability")) : stageProbability(st, stage),
    closeDate: s(f, "closeDate"),
    companyId: s(f, "companyId"),
    contactId: s(f, "contactId"),
    source: s(f, "source"),
    region: s(f, "region"),
    leadQuality: s(f, "leadQuality") as "weak" | null,
    viaPartner: f.get("viaPartner") === "on",
    partnerName: s(f, "partnerName"),
    inProcurement: f.get("inProcurement") === "on",
    nextStep: s(f, "nextStep"),
    nextStepDate: s(f, "nextStepDate"),
    lostReason: s(f, "lostReason"),
    updatedAt: new Date(),
    closedAt: st.stages.find((x) => x.key === stage)?.kind === "open" ? null : before.closedAt ?? new Date(),
  };
  await db.update(deals).set(patch).where(eq(deals.id, id));
  if (stage !== before.stage) {
    await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId: id, type: "stage", body: `Stage: ${stageLabel(st, before.stage)} → ${stageLabel(st, stage)}` });
    await db.update(deals).set({ lastActivityAt: new Date() }).where(eq(deals.id, id));
  }
  revalidatePath("/", "layout");
}

export async function moveDealStage(id: string, stage: string) {
  const u = await requireUser();
  const st = withDefaults(u.org.settings);
  const before = await db.query.deals.findFirst({ where: visible(u, deals.orgId, deals.ownerId, eq(deals.id, id)) });
  if (!before || before.stage === stage || !st.stages.some((x) => x.key === stage)) return;
  const kind = st.stages.find((x) => x.key === stage)?.kind;
  await db.update(deals).set({
    stage,
    probability: stageProbability(st, stage),
    lastActivityAt: new Date(),
    updatedAt: new Date(),
    closedAt: kind === "open" ? null : new Date(),
  }).where(eq(deals.id, id));
  await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId: id, type: "stage", body: `Stage: ${stageLabel(st, before.stage)} → ${stageLabel(st, stage)}` });
  revalidatePath("/", "layout");
}

export async function addNote(f: FormData) {
  const u = await requireUser();
  const dealId = s(f, "dealId");
  const contactId = s(f, "contactId");
  const body = s(f, "body");
  if (!body) return;
  const type = (s(f, "type") as "note") ?? "note";
  await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId, contactId, type, body });
  if (dealId) await db.update(deals).set({ lastActivityAt: new Date(), firstResponseAt: sql`coalesce(${deals.firstResponseAt}, now())` }).where(eq(deals.id, dealId));
  if (contactId) await db.update(contacts).set({ lastContactAt: new Date() }).where(eq(contacts.id, contactId));
  revalidatePath("/", "layout");
}

export async function createContact(f: FormData) {
  const u = await requireUser();
  const [row] = await db.insert(contacts).values({
    orgId: u.orgId,
    ownerId: u.id,
    firstName: s(f, "firstName") ?? "Unknown",
    lastName: s(f, "lastName"),
    jobTitle: s(f, "jobTitle"),
    email: s(f, "email")?.toLowerCase() ?? null,
    phone: s(f, "phone"),
    country: s(f, "country"),
    companyId: s(f, "companyId"),
  }).returning();
  revalidatePath("/", "layout");
  redirect(`/contacts/${row.id}`);
}

export async function updateContact(f: FormData) {
  const u = await requireUser();
  const id = String(f.get("id"));
  await db.update(contacts).set({
    firstName: s(f, "firstName") ?? "Unknown",
    lastName: s(f, "lastName"),
    jobTitle: s(f, "jobTitle"),
    email: s(f, "email")?.toLowerCase() ?? null,
    phone: s(f, "phone"),
    country: s(f, "country"),
    companyId: s(f, "companyId"),
    nextStep: s(f, "nextStep"),
    nextStepDate: s(f, "nextStepDate"),
    updatedAt: new Date(),
  }).where(visible(u, contacts.orgId, contacts.ownerId, eq(contacts.id, id)));
  revalidatePath("/", "layout");
}

export async function createCompany(f: FormData) {
  const u = await requireUser();
  const [row] = await db.insert(companies).values({
    orgId: u.orgId,
    ownerId: u.id,
    name: s(f, "name") ?? "Unnamed company",
    domain: s(f, "domain"),
    country: s(f, "country"),
    industry: s(f, "industry"),
    companyType: s(f, "companyType"),
  }).returning();
  revalidatePath("/", "layout");
  redirect(`/companies/${row.id}`);
}

export async function updateCompany(f: FormData) {
  const u = await requireUser();
  await db.update(companies).set({
    name: s(f, "name") ?? "Unnamed company",
    domain: s(f, "domain"),
    country: s(f, "country"),
    industry: s(f, "industry"),
    companyType: s(f, "companyType"),
    notes: s(f, "notes"),
    updatedAt: new Date(),
  }).where(and(eq(companies.orgId, u.orgId), eq(companies.id, String(f.get("id")))));
  revalidatePath("/", "layout");
}

export async function createTask(f: FormData) {
  const u = await requireUser();
  const due = s(f, "dueAt");
  await db.insert(tasks).values({
    orgId: u.orgId,
    ownerId: u.id,
    title: s(f, "title") ?? "Follow up",
    kind: (s(f, "kind") as "todo") ?? "todo",
    dueAt: due ? new Date(due) : null,
    dealId: s(f, "dealId"),
    contactId: s(f, "contactId"),
  });
  revalidatePath("/", "layout");
}

export async function toggleTask(id: string, done: boolean) {
  const u = await requireUser();
  await db.update(tasks).set({ doneAt: done ? new Date() : null }).where(visible(u, tasks.orgId, tasks.ownerId, eq(tasks.id, id)));
  revalidatePath("/", "layout");
}

export async function snoozeTask(id: string, days: number) {
  const u = await requireUser();
  await db.update(tasks).set({ dueAt: sql`coalesce(${tasks.dueAt}, now()) + make_interval(days => ${days})`, remindedAt: null })
    .where(visible(u, tasks.orgId, tasks.ownerId, eq(tasks.id, id)));
  revalidatePath("/", "layout");
}

export async function deleteTask(id: string) {
  const u = await requireUser();
  await db.delete(tasks).where(visible(u, tasks.orgId, tasks.ownerId, eq(tasks.id, id)));
  revalidatePath("/", "layout");
}

export async function saveTemplate(f: FormData) {
  const u = await requireUser();
  const id = s(f, "id");
  const scope = s(f, "scope") === "team" && u.role === "admin" ? "team" : "personal";
  const values = {
    name: s(f, "name") ?? "Untitled",
    category: s(f, "category") ?? "General",
    subject: s(f, "subject") ?? "",
    body: s(f, "body") ?? "",
    scope: scope as "team" | "personal",
    updatedAt: new Date(),
  };
  if (id) {
    const t = await db.query.templates.findFirst({ where: and(eq(schema.templates.id, id), eq(schema.templates.orgId, u.orgId)) });
    if (!t) return;
    if (t.scope === "team" ? u.role !== "admin" : t.ownerId !== u.id) return;
    await db.update(schema.templates).set(values).where(eq(schema.templates.id, id));
  } else {
    await db.insert(schema.templates).values({ ...values, orgId: u.orgId, ownerId: u.id });
  }
  revalidatePath("/templates");
  redirect("/templates");
}

export async function copyTemplate(id: string) {
  const u = await requireUser();
  const t = await db.query.templates.findFirst({ where: and(eq(schema.templates.id, id), eq(schema.templates.orgId, u.orgId)) });
  if (!t) return;
  await db.insert(schema.templates).values({ orgId: u.orgId, ownerId: u.id, scope: "personal", category: t.category, name: `${t.name} (copy)`, subject: t.subject, body: t.body });
  revalidatePath("/templates");
}

export async function deleteTemplate(id: string) {
  const u = await requireUser();
  const t = await db.query.templates.findFirst({ where: and(eq(schema.templates.id, id), eq(schema.templates.orgId, u.orgId)) });
  if (!t || (t.scope === "team" ? u.role !== "admin" : t.ownerId !== u.id)) return;
  await db.delete(schema.templates).where(eq(schema.templates.id, id));
  revalidatePath("/templates");
}

export async function createSubscription(f: FormData) {
  const u = await requireUser();
  await db.insert(schema.subscriptions).values({
    orgId: u.orgId,
    ownerId: u.id,
    name: s(f, "name") ?? "Subscription",
    value: s(f, "value"),
    currency: cur(f, withDefaults(u.org.settings).currency),
    startDate: s(f, "startDate") ?? new Date().toISOString().slice(0, 10),
    endDate: s(f, "endDate") ?? new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    dealId: s(f, "dealId"),
    companyId: s(f, "companyId"),
  });
  revalidatePath("/renewals");
}

export async function setSubscriptionStatus(id: string, status: "active" | "renewing" | "ended") {
  const u = await requireUser();
  await db.update(schema.subscriptions).set({ status }).where(and(eq(schema.subscriptions.id, id), eq(schema.subscriptions.orgId, u.orgId)));
  revalidatePath("/renewals");
}

export async function markAllRead() {
  const u = await requireUser();
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.userId, u.id), isNull(schema.notifications.readAt)));
  revalidatePath("/", "layout");
}

/** Sends an approved draft through the user's own Outlook mailbox. Nothing is sent without this tap. */
export async function sendDraft(f: FormData) {
  const u = await requireUser();
  const id = String(f.get("id"));
  const d = await db.query.emailDrafts.findFirst({ where: and(eq(schema.emailDrafts.id, id), eq(schema.emailDrafts.userId, u.id), eq(schema.emailDrafts.status, "draft")) });
  if (!d) return;
  const subject = s(f, "subject") ?? d.subject;
  const body = s(f, "body") ?? d.body;
  const to = s(f, "to") ?? d.to;
  const message = {
    subject,
    body: { contentType: "Text", content: body },
    toRecipients: to.split(/[;,]/).map((a) => ({ emailAddress: { address: a.trim() } })).filter((r) => r.emailAddress.address),
  };
  if (d.replyToMessageId) {
    await graph(u.id, `/me/messages/${d.replyToMessageId}/reply`, { method: "POST", body: JSON.stringify({ message: { toRecipients: message.toRecipients }, comment: body }) });
  } else {
    await graph(u.id, "/me/sendMail", { method: "POST", body: JSON.stringify({ message, saveToSentItems: true }) });
  }
  await db.update(schema.emailDrafts).set({ status: "sent", sentAt: new Date(), subject, body, to }).where(eq(schema.emailDrafts.id, id));
  if (d.dealId || d.contactId) {
    await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId: d.dealId, contactId: d.contactId, type: "email", subject, body });
    if (d.dealId) await db.update(deals).set({ lastActivityAt: new Date(), firstResponseAt: sql`coalesce(${deals.firstResponseAt}, now())` }).where(eq(deals.id, d.dealId));
    if (d.contactId) await db.update(contacts).set({ lastContactAt: new Date() }).where(eq(contacts.id, d.contactId));
  }
  revalidatePath("/", "layout");
}

export async function discardDraft(id: string) {
  const u = await requireUser();
  await db.update(schema.emailDrafts).set({ status: "discarded" }).where(and(eq(schema.emailDrafts.id, id), eq(schema.emailDrafts.userId, u.id)));
  revalidatePath("/", "layout");
}

export async function saveDraft(f: FormData) {
  const u = await requireUser();
  await db.insert(schema.emailDrafts).values({
    orgId: u.orgId,
    userId: u.id,
    to: s(f, "to") ?? "",
    subject: s(f, "subject") ?? "",
    body: s(f, "body") ?? "",
    dealId: s(f, "dealId"),
    contactId: s(f, "contactId"),
    replyToMessageId: s(f, "replyTo"),
  });
  revalidatePath("/", "layout");
}
