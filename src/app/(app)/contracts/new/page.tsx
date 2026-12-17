import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { settingsOf } from "@/lib/queries";
import { visible } from "@/lib/scope";
import { CURRENCIES, fullName, isoDate } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { createContract } from "../../actions";

export const metadata = { title: "New contract" };

export default async function NewContractPage({ searchParams }: { searchParams: Promise<{ dealId?: string }> }) {
  const user = await requireUser();
  const s = settingsOf(user);
  const { dealId } = await searchParams;
  const [deals, companies, contacts] = await Promise.all([
    db.select({ id: schema.deals.id, title: schema.deals.title }).from(schema.deals).where(visible(user, schema.deals.orgId, schema.deals.ownerId)).orderBy(desc(schema.deals.createdAt)).limit(300),
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
    db.select().from(schema.contacts).where(visible(user, schema.contacts.orgId, schema.contacts.ownerId)).orderBy(asc(schema.contacts.firstName)),
  ]);
  const deal = dealId ? await db.query.deals.findFirst({ where: visible(user, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.id, dealId)) }) : null;
  const today = new Date();
  const in30 = new Date(today.getTime() + 30 * 86400000);

  return (
    <div className="max-w-3xl">
      <PageHeader title="New contract" subtitle="Record what the client agreed to pay and how it is split. You can adjust each payment afterwards." />
      <form action={createContract} className="card space-y-6 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Contract name"><input name="name" required defaultValue={deal?.title ?? ""} className="input" /></Field></div>
          <Field label="From deal">
            <select name="dealId" defaultValue={deal?.id ?? ""} className="input"><option value="">—</option>{deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select>
          </Field>
          <Field label="Client">
            <select name="companyId" defaultValue={deal?.companyId ?? ""} className="input"><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </Field>
          <Field label="Send payment reminders to">
            <select name="contactId" defaultValue={deal?.contactId ?? ""} className="input"><option value="">—</option>{contacts.map((c) => <option key={c.id} value={c.id}>{fullName(c)}{c.email ? ` · ${c.email}` : " · no email"}</option>)}</select>
          </Field>
          <Field label="Contract or PO reference"><input name="reference" className="input" /></Field>
          <Field label="Contract value">
            <div className="flex gap-2">
              <input name="value" type="number" step="0.01" min="0" required defaultValue={deal?.value ?? ""} className="input" />
              <select name="currency" defaultValue={deal?.currency ?? s.currency} aria-label="Currency" className="input w-24 shrink-0">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</select>
            </div>
          </Field>
          <Field label="Starts"><input name="startDate" type="date" defaultValue={isoDate(today)} className="input" /></Field>
          <Field label="Ends"><input name="endDate" type="date" className="input" /></Field>
        </div>
        <fieldset className="rounded-xl border border-border p-4">
          <legend className="px-2 text-sm font-medium">Payment split</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Percentages, adding up to 100"><input name="split" defaultValue="30, 40, 30" placeholder="30, 40, 30" className="input" /></Field>
            <Field label="First payment due"><input name="firstDue" type="date" defaultValue={isoDate(in30)} className="input" /></Field>
            <Field label="Days between payments"><input name="everyDays" type="number" min="1" max="365" defaultValue={30} className="input" /></Field>
          </div>
          <p className="mt-3 text-xs text-muted">For example “30, 40, 30” makes three payments, or “100” makes one. If the numbers do not add up to 100, one full payment is created and you can split it by hand.</p>
        </fieldset>
        <Field label="Notes"><textarea name="notes" rows={2} className="input" placeholder="Payment terms, retention, anything the team should know" /></Field>
        <SubmitButton>Create contract</SubmitButton>
      </form>
    </div>
  );
}
