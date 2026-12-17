import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Contract, Payment } from "@/db/schema";
import { fullName, money } from "./format";

const { contracts, payments } = schema;
const day = 86400000;

/** Days past the due date for an unpaid payment; 0 or less means not late. */
export function daysLate(p: Pick<Payment, "dueDate" | "status">, now = new Date()) {
  if (p.status === "paid") return 0;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((today - new Date(`${p.dueDate}T00:00:00Z`).getTime()) / day);
}

export type PaymentState = "paid" | "overdue" | "invoiced" | "upcoming";
export function paymentState(p: Pick<Payment, "dueDate" | "status">, now = new Date()): PaymentState {
  if (p.status === "paid") return "paid";
  return daysLate(p, now) > 0 ? "overdue" : p.status;
}

/** "30, 40, 30" or "30/40/30" → [30, 40, 30]. Returns null unless the parts are positive and add up to 100. */
export function parseSplit(text: string): number[] | null {
  const parts = text.split(/[\s,;/+]+/).map((x) => Number(x.replace("%", ""))).filter((n) => !Number.isNaN(n) && n > 0);
  if (!parts.length) return null;
  const total = parts.reduce((a, b) => a + b, 0);
  return Math.abs(total - 100) < 0.01 ? parts : null;
}

/** Turn a percentage split into instalments. The last one absorbs rounding so they sum to the contract value. */
export function buildSchedule(value: number, split: number[], firstDue: string, everyDays: number) {
  let used = 0;
  return split.map((pct, i) => {
    const last = i === split.length - 1;
    const amount = last ? Math.round((value - used) * 100) / 100 : Math.round(value * pct) / 100;
    used += amount;
    const due = new Date(new Date(`${firstDue}T00:00:00Z`).getTime() + i * everyDays * day);
    return {
      label: split.length === 1 ? "Full payment" : `Payment ${i + 1} of ${split.length} (${pct}%)`,
      amount: amount.toFixed(2),
      dueDate: due.toISOString().slice(0, 10),
    };
  });
}

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The reminder email for a payment. The tone steps up with each reminder already sent. */
export function reminderEmail(o: { contract: Contract; payment: Payment; firstName?: string | null; senderName: string; orgName: string }) {
  const { contract, payment } = o;
  const late = daysLate(payment);
  const amount = money(payment.amount, contract.currency);
  const invoice = payment.invoiceNumber ? `invoice ${payment.invoiceNumber}` : "our invoice";
  const what = `${payment.label} for ${contract.name}`;
  const hello = `Dear ${o.firstName || "Sir or Madam"},`;
  const sign = `Kind regards,\n${o.senderName}\n${o.orgName}`;
  const ref = contract.reference ? ` (ref. ${contract.reference})` : "";

  if (late <= 0) {
    return {
      subject: `Upcoming payment: ${contract.name}`,
      body: `${hello}\n\nA short note that ${what}${ref}, ${amount}, falls due on ${longDate(payment.dueDate)}.\n\nIf you need anything from us to process it, such as a copy of ${invoice} or supporting documents, please let me know.\n\n${sign}`,
    };
  }
  if (payment.reminderCount === 0) {
    return {
      subject: `Payment reminder: ${contract.name}`,
      body: `${hello}\n\nI hope you are well. Our records show that ${what}${ref}, ${amount}, was due on ${longDate(payment.dueDate)} and has not yet reached us.\n\nIt may simply have been overlooked. Could you let me know when we can expect payment, or whether you need a copy of ${invoice}? If it has already been paid, please ignore this note and accept my thanks.\n\n${sign}`,
    };
  }
  if (payment.reminderCount === 1) {
    return {
      subject: `Second reminder: payment overdue for ${contract.name}`,
      body: `${hello}\n\nI am following up on my earlier note. ${what}${ref}, ${amount}, is now ${late} days overdue (due ${longDate(payment.dueDate)}).\n\nPlease could you confirm a payment date this week? If there is a query on ${invoice} or anything holding it up on your side, tell me and we will resolve it quickly.\n\n${sign}`,
    };
  }
  return {
    subject: `Overdue payment: ${contract.name}, ${late} days`,
    body: `${hello}\n\nDespite our previous reminders, ${what}${ref}, ${amount}, remains unpaid ${late} days after its due date of ${longDate(payment.dueDate)}.\n\nWe value working with you and would like to settle this without affecting the programme. Please arrange payment or call me within the next five working days to agree a date.\n\n${sign}`,
  };
}

/**
 * Draft a payment reminder for the client. It lands in "Emails waiting for your tap";
 * nothing is sent until the owner presses Send. Returns null when there is nobody to write to.
 */
export async function draftReminder(orgId: string, orgName: string, paymentId: string, sender: { id: string; name: string }, createdBy: "ai" | "user") {
  const [row] = await db
    .select({ payment: payments, contract: contracts })
    .from(payments)
    .innerJoin(contracts, eq(payments.contractId, contracts.id))
    .where(and(eq(payments.id, paymentId), eq(payments.orgId, orgId)));
  if (!row || row.payment.status === "paid") return null;
  const deal = row.contract.dealId ? await db.query.deals.findFirst({ where: eq(schema.deals.id, row.contract.dealId) }) : null;
  const contactId = row.contract.contactId ?? deal?.contactId ?? null;
  const contact = contactId ? await db.query.contacts.findFirst({ where: eq(schema.contacts.id, contactId) }) : null;
  if (!contact?.email) return null;

  const mail = reminderEmail({ contract: row.contract, payment: row.payment, firstName: contact.firstName, senderName: sender.name, orgName });
  const [draft] = await db.insert(schema.emailDrafts).values({
    orgId, userId: sender.id, dealId: row.contract.dealId, contactId: contact.id, to: contact.email, subject: mail.subject, body: mail.body, createdBy,
  }).returning();
  await db.update(payments).set({ reminderCount: sql`${payments.reminderCount} + 1`, lastReminderAt: new Date() }).where(eq(payments.id, paymentId));
  return { draft, to: fullName(contact), contract: row.contract, payment: row.payment };
}

/** Totals for a set of contracts, in each contract's own currency. */
export async function paymentsFor(contractIds: string[]) {
  if (!contractIds.length) return [];
  return db.select().from(payments).where(sql`${payments.contractId} in ${contractIds}`).orderBy(asc(payments.dueDate));
}
