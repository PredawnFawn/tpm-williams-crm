import Link from "next/link";
import { and, asc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { settingsOf } from "@/lib/queries";
import { visible } from "@/lib/scope";
import { CURRENCIES, daysSince, money, shortDate } from "@/lib/format";
import { PageHeader, Tabs, Empty, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { createSubscription, setSubscriptionStatus } from "../actions";

export const metadata = { title: "Renewals" };
const sub = schema.subscriptions;

export default async function RenewalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const s = settingsOf(user);
  const tab = (await searchParams).tab ?? "60";
  const cond: Record<string, SQL | undefined> = {
    "60": and(gte(sub.endDate, sql`current_date`), lte(sub.endDate, sql`current_date + 60`), sql`${sub.status} <> 'ended'`),
    "365": and(gte(sub.endDate, sql`current_date`), lte(sub.endDate, sql`current_date + 365`), sql`${sub.status} <> 'ended'`),
    all: undefined,
    renewing: eq(sub.status, "renewing"),
    ended: eq(sub.status, "ended"),
  };
  const [rows, companies] = await Promise.all([
    db.select({ sub, companyName: schema.companies.name }).from(sub).leftJoin(schema.companies, eq(sub.companyId, schema.companies.id))
      .where(visible(user, sub.orgId, sub.ownerId, cond[tab])).orderBy(asc(sub.endDate)),
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
  ]);
  return (
    <>
      <PageHeader title="Renewals" subtitle="Retainers, frameworks and term contracts from won deals, by the day they end. Your AI flags each one 60 days ahead." />
      <AiActions
        actions={[
          { label: "Plan my renewals", prompt: "Look at contracts and retainers ending in the next 12 months. For each, propose when to start the renewal conversation and create a task for it." },
          { label: "Who might not renew?", prompt: "Which clients with contracts ending soon look at risk of not renewing, judging by recent activity on their deals and contacts? Explain why." },
        ]}
      />
      <div className="my-5">
        <Tabs active={tab} items={[{ key: "60", label: "Next 60 days" }, { key: "365", label: "Next 12 months" }, { key: "all", label: "All" }, { key: "renewing", label: "Renewing" }, { key: "ended", label: "Ended" }].map((t) => ({ ...t, href: `/renewals?tab=${t.key}` }))} />
      </div>
      <div className="card overflow-x-auto">
        {rows.length === 0 ? <Empty>{tab === "60" ? "Nothing ends in the next 60 days." : "Nothing here."}</Empty> : (
          <table className="w-full min-w-[720px]">
            <thead className="border-b border-border"><tr><th className="th">Contract</th><th className="th">Client</th><th className="th">Value</th><th className="th">Ends</th><th className="th">Status</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ sub: r, companyName }) => {
                const left = -(daysSince(r.endDate) ?? 0);
                return (
                  <tr key={r.id}>
                    <td className="td font-medium">{r.dealId ? <Link href={`/deals/${r.dealId}`} className="text-rose-300 hover:underline">{r.name}</Link> : r.name}</td>
                    <td className="td">{companyName ?? "—"}</td>
                    <td className="td">{money(r.value, r.currency)}</td>
                    <td className="td">{shortDate(r.endDate)} {r.status !== "ended" && left >= 0 && left <= 60 && <Tag tone="warn">{left} days</Tag>}</td>
                    <td className="td capitalize">{r.status}</td>
                    <td className="td">
                      <div className="flex justify-end gap-2">
                        {r.status !== "renewing" && <form action={setSubscriptionStatus.bind(null, r.id, "renewing")}><button className="btn-ghost">Renewing</button></form>}
                        {r.status !== "ended" && <form action={setSubscriptionStatus.bind(null, r.id, "ended")}><button className="btn-ghost">Ended</button></form>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <details className="card mt-6 p-5">
        <summary className="cursor-pointer font-medium">Add a contract or retainer</summary>
        <form action={createSubscription} className="mt-4 grid gap-4 sm:grid-cols-5">
          <div className="sm:col-span-2"><Field label="Name"><input name="name" required className="input" /></Field></div>
          <Field label="Client"><select name="companyId" className="input"><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Value"><div className="flex gap-2"><input name="value" type="number" min="0" className="input" /><select name="currency" defaultValue={s.currency} aria-label="Currency" className="input w-24 shrink-0">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</select></div></Field>
          <Field label="Starts"><input name="startDate" type="date" required className="input" /></Field>
          <Field label="Ends"><input name="endDate" type="date" required className="input" /></Field>
          <div className="self-end"><SubmitButton>Add</SubmitButton></div>
        </form>
      </details>
    </>
  );
}
