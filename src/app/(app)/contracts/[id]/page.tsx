import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { fullName, money, shortDate } from "@/lib/format";
import { daysLate, paymentState, paymentsFor } from "@/lib/contracts";
import { PageHeader, Stat, Empty, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { addPayment, deleteContract, deletePayment, draftPaymentReminder, markInvoiced, markPaid, reopenPayment, updateContract } from "../../actions";

const c = schema.contracts;

export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  const { id } = await params;
  const { note } = await searchParams;
  const user = await requireUser();
  const contract = await db.query.contracts.findFirst({ where: visible(user, c.orgId, c.ownerId, eq(c.id, id)) });
  if (!contract) notFound();
  const [company, contact, contacts, payments] = await Promise.all([
    contract.companyId ? db.query.companies.findFirst({ where: eq(schema.companies.id, contract.companyId) }) : null,
    contract.contactId ? db.query.contacts.findFirst({ where: eq(schema.contacts.id, contract.contactId) }) : null,
    db.select().from(schema.contacts).where(visible(user, schema.contacts.orgId, schema.contacts.ownerId)).orderBy(asc(schema.contacts.firstName)),
    paymentsFor([id]),
  ]);
  const m = (n: number | string) => money(n, contract.currency);
  const total = (list: typeof payments) => list.reduce((a, p) => a + Number(p.amount), 0);
  const scheduled = total(payments);
  const gap = Math.round((Number(contract.value) - scheduled) * 100) / 100;
  const overdue = payments.filter((p) => paymentState(p) === "overdue");

  return (
    <>
      <PageHeader
        title={contract.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-3">
            <Tag tone={contract.status === "active" ? "good" : "muted"}>{contract.status}</Tag>
            {company && <Link href={`/companies/${company.id}`} className="text-rose-300 hover:underline">{company.name}</Link>}
            {contract.dealId && <Link href={`/deals/${contract.dealId}`} className="text-rose-300 hover:underline">Open the deal</Link>}
            {contract.reference && <span>Ref. {contract.reference}</span>}
            {contract.startDate && <span>{shortDate(contract.startDate)}{contract.endDate ? ` to ${shortDate(contract.endDate)}` : ""}</span>}
          </span>
        }
      />
      <AiActions
        actions={[
          { label: "Summarise payments", prompt: `Summarise the payment position of the contract "${contract.name}" (id ${contract.id}): what is paid, what is due next, what is late, and what to do.` },
          { label: "Draft a reminder", prompt: `Draft a payment reminder for the contract "${contract.name}" (id ${contract.id}) for its most overdue payment, in a tone that fits the reminders already sent.` },
        ]}
      />
      {note === "no-contact" && (
        <p className="mt-4 rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-300" role="alert">
          No reminder was drafted, because this contract has no client contact with an email address. Choose one under “Contract details” below.
        </p>
      )}

      <div className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Contract value" value={m(contract.value)} />
        <Stat label="Invoiced" value={m(total(payments.filter((p) => p.status !== "upcoming")))} />
        <Stat label="Received" value={m(total(payments.filter((p) => p.status === "paid")))} />
        <Stat label="Overdue" value={m(total(overdue))} sub={overdue.length ? `${overdue.length} payment${overdue.length > 1 ? "s" : ""}, oldest ${Math.max(...overdue.map((p) => daysLate(p)))} days late` : "Nothing late"} accent={overdue.length > 0} />
      </div>

      <h2 className="mb-3 text-xl font-semibold">Payment schedule</h2>
      {Math.abs(gap) >= 0.01 && (
        <p className="mb-3 rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          The payments add up to {m(scheduled)}, which is {m(Math.abs(gap))} {gap > 0 ? "less" : "more"} than the contract value.
        </p>
      )}
      <div className="card overflow-x-auto">
        {payments.length === 0 ? <Empty>No payments scheduled yet. Add the first one below.</Empty> : (
          <table className="w-full min-w-[860px]">
            <thead className="border-b border-border"><tr><th className="th">Payment</th><th className="th">Amount</th><th className="th">Due</th><th className="th">Status</th><th className="th">Reminders</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-border">
              {payments.map((p) => {
                const state = paymentState(p);
                return (
                  <tr key={p.id}>
                    <td className="td font-medium">{p.label}{p.invoiceNumber && <p className="font-normal text-muted">Invoice {p.invoiceNumber}</p>}</td>
                    <td className="td whitespace-nowrap">{m(p.amount)}</td>
                    <td className="td whitespace-nowrap">{shortDate(p.dueDate)}</td>
                    <td className="td whitespace-nowrap">
                      {state === "paid" && <Tag tone="good">Paid {shortDate(p.paidAt)}</Tag>}
                      {state === "overdue" && <Tag tone="bad">{daysLate(p)} days late</Tag>}
                      {state === "invoiced" && <Tag>Invoiced</Tag>}
                      {state === "upcoming" && <Tag tone="warn">Not invoiced</Tag>}
                    </td>
                    <td className="td">{p.reminderCount ? `${p.reminderCount} · last ${shortDate(p.lastReminderAt)}` : "—"}</td>
                    <td className="td">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {p.status === "upcoming" && (
                          <form action={markInvoiced} className="flex items-center gap-2">
                            <input type="hidden" name="id" value={p.id} />
                            <input name="invoiceNumber" placeholder="Invoice no." aria-label="Invoice number" className="input w-28 py-1.5" />
                            <SubmitButton className="btn">Invoiced</SubmitButton>
                          </form>
                        )}
                        {p.status !== "paid" && <form action={draftPaymentReminder.bind(null, p.id)}><SubmitButton className="btn">Draft reminder</SubmitButton></form>}
                        {p.status !== "paid" && <form action={markPaid.bind(null, p.id)}><SubmitButton className="btn">Paid</SubmitButton></form>}
                        {p.status !== "upcoming" && <form action={reopenPayment.bind(null, p.id)}><SubmitButton className="btn-ghost">Undo</SubmitButton></form>}
                        {p.status === "upcoming" && <form action={deletePayment.bind(null, p.id)}><SubmitButton className="btn-ghost">Remove</SubmitButton></form>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <form action={addPayment} className="card mt-4 grid items-end gap-4 p-5 sm:grid-cols-[2fr_1fr_1fr_auto]">
        <input type="hidden" name="contractId" value={contract.id} />
        <Field label="Add a payment"><input name="label" required placeholder="e.g. Stage 3 report issued" className="input" /></Field>
        <Field label={`Amount (${contract.currency})`}><input name="amount" type="number" step="0.01" min="0.01" required defaultValue={gap > 0 ? gap : ""} className="input" /></Field>
        <Field label="Due"><input name="dueDate" type="date" required className="input" /></Field>
        <SubmitButton className="btn">Add</SubmitButton>
      </form>

      <details className="card mt-6 p-5">
        <summary className="cursor-pointer font-medium">Contract details</summary>
        <form action={updateContract} className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={contract.id} />
          <Field label="Contract name"><input name="name" required defaultValue={contract.name} className="input" /></Field>
          <Field label="Contract or PO reference"><input name="reference" defaultValue={contract.reference ?? ""} className="input" /></Field>
          <Field label="Send payment reminders to">
            <select name="contactId" defaultValue={contract.contactId ?? ""} className="input">
              <option value="">—</option>
              {contacts.map((x) => <option key={x.id} value={x.id}>{fullName(x)}{x.email ? ` · ${x.email}` : " · no email"}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select name="status" defaultValue={contract.status} className="input"><option value="active">Active</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>
          </Field>
          <Field label="Starts"><input name="startDate" type="date" defaultValue={contract.startDate ?? ""} className="input" /></Field>
          <Field label="Ends"><input name="endDate" type="date" defaultValue={contract.endDate ?? ""} className="input" /></Field>
          <div className="sm:col-span-2"><Field label="Notes"><textarea name="notes" rows={2} defaultValue={contract.notes ?? ""} className="input" /></Field></div>
          <div><SubmitButton>Save</SubmitButton></div>
        </form>
        {contact && !contact.email && <p className="mt-3 text-sm text-amber-300">{fullName(contact)} has no email address, so reminders cannot be drafted.</p>}
        <form action={deleteContract.bind(null, contract.id)} className="mt-6 border-t border-border pt-4">
          <SubmitButton className="btn-ghost text-red-300">Delete this contract and its payments</SubmitButton>
        </form>
      </details>
    </>
  );
}
