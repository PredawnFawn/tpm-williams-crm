import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { FileDown, Plus, Upload } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { listContacts, settingsOf } from "@/lib/queries";
import { daysSince, fullName, relTime, shortDate } from "@/lib/format";
import { PageHeader, Tag, Empty } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { FilterBar, QuickFilters } from "@/components/deal-filters";
import { ImportContacts } from "@/components/import-contacts";

export const metadata = { title: "Contacts" };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; company?: string; country?: string; quiet?: string }> }) {
  const user = await requireUser();
  const f = await searchParams;
  const s = settingsOf(user);
  const [rows, companies, countries] = await Promise.all([
    listContacts(user, f),
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
    db.selectDistinct({ v: schema.contacts.country }).from(schema.contacts).where(eq(schema.contacts.orgId, user.orgId)),
  ]);
  return (
    <>
      <PageHeader title="Contacts" subtitle={`Showing ${rows.length} people`}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download */}
        <a href="/api/export/contacts" className="btn-ghost"><FileDown size={16} /> Export to Excel</a>
        <ImportContacts outlook={s.integrations.outlookContacts}><Upload size={16} /> Import</ImportContacts>
        <Link href="/contacts/new" className="btn-primary"><Plus size={16} /> New contact</Link>
      </PageHeader>
      <AiActions
        actions={[
          { label: "Find and merge duplicate people", prompt: "Look through my contacts for likely duplicates (same email, or same name at the same company). List them and tell me which record you would keep. Do not delete anything; fix obvious missing fields on the record to keep." },
          { label: "Who has gone quiet?", prompt: "Which contacts on open deals have gone quiet (no contact for 30+ days)? For each, suggest the next step and create a follow-up task." },
        ]}
      />
      <div className="my-5 flex flex-wrap items-center gap-3">
        <FilterBar
          searchPlaceholder="Search name, email, title, phone or company"
          selects={[
            { name: "company", label: "All companies", options: companies.map((c) => ({ value: c.id, label: c.name })) },
            { name: "country", label: "All countries", options: countries.filter((c) => c.v).map((c) => ({ value: c.v!, label: c.v! })) },
          ]}
        />
        <QuickFilters param="quiet" items={[{ value: "1", label: "Gone quiet" }]} />
      </div>
      <div className="card overflow-x-auto">
        {rows.length === 0 ? (
          <Empty>No contacts yet. Import from Outlook or Excel, or add one.</Empty>
        ) : (
          <table className="w-full min-w-[1000px]">
            <thead className="border-b border-border">
              <tr>
                <th className="th">Name</th><th className="th">Job title</th><th className="th">Company</th><th className="th">Email</th>
                <th className="th">Phone</th><th className="th">Open deals</th><th className="th">Last contact</th><th className="th">Next step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ contact: c, companyName, openDeals, dealNextStep, dealNextDate }) => {
                const quiet = openDeals > 0 && (daysSince(c.lastContactAt) ?? 999) >= 30;
                const next = c.nextStep ?? dealNextStep;
                const nextDate = c.nextStepDate ?? dealNextDate;
                return (
                  <tr key={c.id} className="hover:bg-surface-2/50">
                    <td className="td">
                      <Link href={`/contacts/${c.id}`} className="font-medium text-rose-300 hover:underline">{fullName(c)}</Link>
                      {quiet && <div className="mt-1"><Tag tone="warn">Gone quiet</Tag></div>}
                    </td>
                    <td className="td">{c.jobTitle ?? "—"}</td>
                    <td className="td">{c.companyId ? <Link href={`/companies/${c.companyId}`} className="text-rose-300 hover:underline">{companyName}</Link> : "—"}</td>
                    <td className="td">{c.email ? <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a> : "—"}</td>
                    <td className="td">{c.phone ?? "—"}</td>
                    <td className="td">{openDeals}</td>
                    <td className="td">{c.lastContactAt ? relTime(c.lastContactAt) : "—"}</td>
                    <td className="td max-w-xs">{next ?? "—"}{nextDate && <div className="text-muted">{shortDate(nextDate)}</div>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
