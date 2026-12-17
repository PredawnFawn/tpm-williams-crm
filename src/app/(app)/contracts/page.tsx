import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { settingsOf } from "@/lib/queries";
import { visible } from "@/lib/scope";
import { convert, money, shortDate } from "@/lib/format";
import { daysLate, paymentState, paymentsFor } from "@/lib/contracts";
import { PageHeader, Stat, Empty, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { SubmitButton } from "@/components/client-forms";
import { draftPaymentReminder, markInvoiced, markPaid } from "../actions";

export const metadata = { title: "Contracts & payments" };
const c = schema.contracts;

export default async function ContractsPage() {
  const user = await requireUser();
  const s = settingsOf(user);
  const rows = await db
    .select({ contract: c, companyName: schema.companies.name })
    .from(c)
    .leftJoin(schema.companies, eq(c.companyId, schema.companies.id))
    .where(visible(user, c.orgId, c.ownerId))
    .orderBy(desc(c.createdAt));
  const payments = await paymentsFor(rows.map((r) => r.contract.id));
  const byId = new Map(rows.map((r) => [r.contract.id, r]));
  const live = payments.filter((p) => byId.get(p.contractId)?.contract.status !== "cancelled");
  /** Amount in the reporting currency. */
  const base = (amount: string | number, contractId: string) => convert(Number(amount), byId.get(contractId)!.contract.currency, s.currency);
  const sum = (list: typeof payments) => list.reduce((a, p) => a + base(p.amount, p.contractId), 0);
  const m = (n: number) => money(n, s.currency, true);

  const overdue = live.filter((p) => paymentState(p) === "overdue").sort((a, b) => daysLate(b) - daysLate(a));
  const soon = live.filter((p) => p.status !== "paid" && daysLate(p) <= 0 && daysLate(p) >= -30);
  const unpaid = live.filter((p) => p.status !== "paid");
  const contracted = rows.filter((r) => r.contract.status !== "cancelled").reduce((a, r) => a + convert(Number(r.contract.value), r.contract.currency, s.currency), 0);

  // Money still to come in, by the month it falls due. Anything already late sits in the current month.
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    return { key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }), total: 0, late: 0 };
  });
  for (const p of unpaid) {
    const late = daysLate(p) > 0;
    const slot = months.find((x) => x.key === (late ? months[0].key : p.dueDate.slice(0, 7)));
    if (!slot) continue;
    slot.total += base(p.amount, p.contractId);
    if (late) slot.late += base(p.amount, p.contractId);
  }
  const maxMonth = Math.max(1, ...months.map((x) => x.total));

  const PaymentRow = ({ p, late }: { p: (typeof payments)[number]; late: boolean }) => {
    const r = byId.get(p.contractId)!;
    return (
      <tr>
        <td className="td">
          <Link href={`/contracts/${p.contractId}`} className="font-medium text-rose-300 hover:underline">{r.contract.name}</Link>
          <p className="text-muted">{p.label}{p.invoiceNumber ? ` · inv. ${p.invoiceNumber}` : ""}</p>
        </td>
        <td className="td">{r.companyName ?? "—"}</td>
        <td className="td whitespace-nowrap font-medium">{money(p.amount, r.contract.currency)}</td>
        <td className="td whitespace-nowrap">
          {shortDate(p.dueDate)}{" "}
          {late ? <Tag tone="bad">{daysLate(p)} days late</Tag> : p.status === "invoiced" ? <Tag>Invoiced</Tag> : <Tag tone="warn">Not invoiced</Tag>}
        </td>
        <td className="td">{late ? (p.reminderCount ? `${p.reminderCount} sent · ${shortDate(p.lastReminderAt)}` : "None yet") : ""}</td>
        <td className="td">
          <div className="flex justify-end gap-2">
            {late && <form action={draftPaymentReminder.bind(null, p.id)}><SubmitButton className="btn">Draft reminder</SubmitButton></form>}
            {!late && p.status === "upcoming" && (
              <form action={markInvoiced}><input type="hidden" name="id" value={p.id} /><SubmitButton className="btn">Mark invoiced</SubmitButton></form>
            )}
            <form action={markPaid.bind(null, p.id)}><SubmitButton className="btn-ghost">Mark paid</SubmitButton></form>
          </div>
        </td>
      </tr>
    );
  };
  const head = (
    <thead className="border-b border-border">
      <tr><th className="th">Contract</th><th className="th">Client</th><th className="th">Amount</th><th className="th">Due</th><th className="th">Reminders</th><th className="th" /></tr>
    </thead>
  );

  return (
    <>
      <PageHeader title="Contracts & payments" subtitle="What each client agreed to pay, how it is split, what is due next and what is late.">
        <Link href="/contracts/new" className="btn-primary"><Plus size={16} /> New contract</Link>
      </PageHeader>
      <AiActions
        actions={[
          { label: "Who owes us money?", prompt: "List the overdue payments by client, with amounts, days late and how many reminders went out. Say who to chase first and why." },
          { label: "Draft reminders for late payments", prompt: "For every overdue payment, draft a reminder email to the client contact. Use a firmer tone where reminders have already been sent." },
          { label: "Cash expected this quarter", prompt: "Summarise the payments due in the next 90 days by month and by client, and flag any that look at risk." },
        ]}
      />

      <div className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Contracted" value={m(contracted)} sub={`${rows.filter((r) => r.contract.status === "active").length} active contracts`} />
        <Stat label="Invoiced" value={m(sum(live.filter((p) => p.status !== "upcoming")))} />
        <Stat label="Received" value={m(sum(live.filter((p) => p.status === "paid")))} />
        <Stat label="Still to come" value={m(sum(unpaid))} sub={`${unpaid.length} payments`} />
        <Stat label="Overdue" value={m(sum(overdue))} sub={`${overdue.length} payment${overdue.length === 1 ? "" : "s"}`} accent={overdue.length > 0} />
      </div>

      <h2 className="mb-3 mt-8 text-xl font-semibold">Needs chasing <span className="text-base font-normal text-muted">{overdue.length}</span></h2>
      <div className="card overflow-x-auto">
        {overdue.length === 0 ? <Empty>Nothing is overdue.</Empty> : (
          <table className="w-full min-w-[820px]">{head}<tbody className="divide-y divide-border">{overdue.map((p) => <PaymentRow key={p.id} p={p} late />)}</tbody></table>
        )}
      </div>

      <h2 className="mb-3 mt-8 text-xl font-semibold">Due in the next 30 days <span className="text-base font-normal text-muted">{soon.length}</span></h2>
      <div className="card overflow-x-auto">
        {soon.length === 0 ? <Empty>No payments fall due in the next 30 days.</Empty> : (
          <table className="w-full min-w-[820px]">{head}<tbody className="divide-y divide-border">{soon.map((p) => <PaymentRow key={p.id} p={p} late={false} />)}</tbody></table>
        )}
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <section>
          <h2 className="mb-3 text-xl font-semibold">Contracts <span className="text-base font-normal text-muted">{rows.length}</span></h2>
          <div className="card overflow-x-auto">
            {rows.length === 0 ? <Empty>No contracts yet. Create one when a deal is won.</Empty> : (
              <table className="w-full min-w-[640px]">
                <thead className="border-b border-border"><tr><th className="th">Contract</th><th className="th">Client</th><th className="th">Value</th><th className="th">Paid</th><th className="th">Next payment</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {rows.map(({ contract: r, companyName }) => {
                    const mine = payments.filter((p) => p.contractId === r.id);
                    const paid = mine.filter((p) => p.status === "paid").reduce((a, p) => a + Number(p.amount), 0);
                    const pct = Number(r.value) ? Math.min(100, Math.round((paid / Number(r.value)) * 100)) : 0;
                    const next = mine.find((p) => p.status !== "paid");
                    return (
                      <tr key={r.id}>
                        <td className="td">
                          <Link href={`/contracts/${r.id}`} className="font-medium text-rose-300 hover:underline">{r.name}</Link>
                          {r.status !== "active" && <span className="ml-2"><Tag>{r.status}</Tag></span>}
                        </td>
                        <td className="td">{companyName ?? "—"}</td>
                        <td className="td whitespace-nowrap">{money(r.value, r.currency)}</td>
                        <td className="td">
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 rounded-full bg-surface-2" role="img" aria-label={`${pct}% paid`}><div className="h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} /></div>
                            <span className="text-muted">{pct}%</span>
                          </div>
                        </td>
                        <td className="td whitespace-nowrap">
                          {next ? <>{shortDate(next.dueDate)} · {money(next.amount, r.currency, true)} {paymentState(next) === "overdue" && <Tag tone="bad">Late</Tag>}</> : mine.length ? <Tag tone="good">Fully paid</Tag> : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-semibold">Cash expected <span className="text-base font-normal text-muted">in {s.currency}</span></h2>
          <div className="card p-5">
            <div className="flex h-44 items-end gap-2">
              {months.map((x) => (
                <div key={x.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs" title={`${x.label}: ${m(x.total)}${x.late ? `, of which ${m(x.late)} is already late` : ""}`}>
                  <span className="text-muted">{x.total ? m(x.total).replace(`${s.currency}\u00a0`, "") : ""}</span>
                  <div className="relative w-full rounded-t-md bg-emerald-400/70" style={{ height: `${(x.total / maxMonth) * 70}%`, minHeight: x.total ? 4 : 0 }}>
                    <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-rose-500" style={{ height: `${x.total ? (x.late / x.total) * 100 : 0}%` }} />
                  </div>
                  <span className="text-muted">{x.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">Unpaid amounts by the month they fall due. Red is already late.</p>
          </div>
        </section>
      </div>
    </>
  );
}
