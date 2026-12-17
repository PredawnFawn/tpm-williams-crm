"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ilike } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { listOutlookContacts, meetingTranscript, uploadToOneDrive } from "@/lib/m365";
import { getMail } from "@/lib/mail";
import { runAssistant } from "@/lib/ai";

export async function uploadDealFile(_prev: unknown, f: FormData): Promise<{ ok?: boolean; error?: string }> {
  const u = await requireUser();
  const dealId = String(f.get("dealId"));
  const file = f.get("file") as File | null;
  if (!file || file.size === 0) return { error: "Choose a file first." };
  if (file.size > 4 * 1024 * 1024) return { error: "Files up to 4 MB for now. Larger files: put them in SharePoint and paste the link as a note." };
  const deal = await db.query.deals.findFirst({ where: visible(u, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.id, dealId)) });
  if (!deal) return { error: "Deal not found." };
  const r = await uploadToOneDrive(u.id, deal.title, file.name, await file.arrayBuffer());
  await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId, type: "file", subject: r.name, url: r.url, body: "Saved to OneDrive (TPM CRM folder)" });
  revalidatePath(`/deals/${dealId}`);
  return { ok: true };
}

/** Pulls a Teams meeting transcript and lets the AI file it onto the deal (activity, next step, tasks). */
export async function importTranscript(f: FormData) {
  const u = await requireUser();
  const dealId = String(f.get("dealId"));
  const joinUrl = String(f.get("joinUrl"));
  const subject = String(f.get("subject") ?? "Teams meeting");
  const deal = await db.query.deals.findFirst({ where: visible(u, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.id, dealId)) });
  if (!deal) return;
  const text = await meetingTranscript(u.id, joinUrl);
  if (!text) {
    await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId, type: "note", body: `No Teams transcript found for "${subject}". Turn on transcription for the meeting next time.` });
  } else {
    await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId, type: "transcript", subject, body: text.slice(0, 100000) });
    await runAssistant(u, `This is the transcript of the Teams meeting "${subject}" about the deal "${deal.title}" (id ${deal.id}). Log a short meeting summary on the deal, update the stage and next step if they changed, and create follow-up tasks for anything we promised.`, { context: text.slice(0, 90000) });
  }
  revalidatePath(`/deals/${dealId}`);
}

/** "File client emails": match recent emails to CRM contacts and log them on their open deal. */
export async function fileClientEmails(messages: { id: string; from: string; subject: string; receivedDateTime: string }[]) {
  const u = await requireUser();
  let filed = 0;
  for (const m of messages) {
    const contact = await db.query.contacts.findFirst({ where: visible(u, schema.contacts.orgId, schema.contacts.ownerId, ilike(schema.contacts.email, m.from)) });
    if (!contact) continue;
    const exists = await db.query.activities.findFirst({ where: and(eq(schema.activities.externalId, m.id), eq(schema.activities.orgId, u.orgId)) });
    if (exists) continue;
    const deal = await db.query.deals.findFirst({ where: and(eq(schema.deals.contactId, contact.id), eq(schema.deals.orgId, u.orgId)), orderBy: (d, { desc }) => desc(d.lastActivityAt) });
    let body = "";
    try {
      const full = (await getMail(u.id, m.id)) as Awaited<ReturnType<typeof getMail>> & { uniqueBody?: { content: string } };
      body = full.uniqueBody?.content ?? full.body.content.split(/\n(?:On .+ wrote:|-{2,} ?Original Message)/)[0];
    } catch {}
    const when = new Date(m.receivedDateTime);
    await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId: deal?.id ?? null, contactId: contact.id, type: "email", subject: m.subject, body: body.slice(0, 20000), externalId: m.id, occurredAt: when });
    await db.update(schema.contacts).set({ lastContactAt: when }).where(eq(schema.contacts.id, contact.id));
    if (deal && deal.lastActivityAt < when) await db.update(schema.deals).set({ lastActivityAt: when }).where(eq(schema.deals.id, deal.id));
    filed++;
  }
  revalidatePath("/", "layout");
  return filed;
}

export async function importOutlookContacts() {
  const u = await requireUser();
  const list = await listOutlookContacts(u.id);
  let added = 0;
  for (const c of list) {
    const email = c.emailAddresses?.[0]?.address?.toLowerCase();
    if (!email) continue;
    const exists = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, u.orgId), eq(schema.contacts.email, email)) });
    if (exists) continue;
    let companyId: string | null = null;
    if (c.companyName) {
      const co = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), ilike(schema.companies.name, c.companyName)) });
      companyId = co?.id ?? (await db.insert(schema.companies).values({ orgId: u.orgId, ownerId: u.id, name: c.companyName, domain: email.split("@")[1] }).returning())[0].id;
    }
    await db.insert(schema.contacts).values({
      orgId: u.orgId, ownerId: u.id, firstName: c.givenName || email.split("@")[0], lastName: c.surname || null, email,
      jobTitle: c.jobTitle || null, phone: c.mobilePhone || c.businessPhones?.[0] || null, companyId,
    });
    added++;
  }
  revalidatePath("/contacts");
  return added;
}
