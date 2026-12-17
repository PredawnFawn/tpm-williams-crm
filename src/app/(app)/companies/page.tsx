import Link from "next/link";
import { FileDown, Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listCompanies } from "@/lib/queries";
import { PageHeader, Empty } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { FilterBar } from "@/components/deal-filters";

export const metadata = { title: "Companies" };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const { q } = await searchParams;
  const rows = await listCompanies(user, q);
  return (
    <>
      <PageHeader title="Companies" subtitle={`${rows.length} companies`}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download */}
        <a href="/api/export/companies" className="btn-ghost"><FileDown size={16} /> Export to Excel</a>
        <Link href="/companies/new" className="btn-primary"><Plus size={16} /> New company</Link>
      </PageHeader>
      <AiActions
        actions={[
          { label: "Fill in country, industry and domain", prompt: "For companies missing country, industry or domain, fill them in where you are confident from the name, contacts' email domains and deal notes. Tell me which ones you left blank." },
          { label: "Find and merge duplicates", prompt: "Look for duplicate companies (same domain or near-identical names). List them and say which record to keep. Do not delete anything." },
        ]}
      />
      <div className="my-5"><FilterBar searchPlaceholder="Search name or website" selects={[]} /></div>
      <div className="card overflow-x-auto">
        {rows.length === 0 ? <Empty>No companies yet.</Empty> : (
          <table className="w-full min-w-[720px]">
            <thead className="border-b border-border"><tr><th className="th">Company</th><th className="th">Country</th><th className="th">Industry</th><th className="th">Type</th><th className="th text-right">Deals</th></tr></thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ company: c, deals }) => (
                <tr key={c.id} className="hover:bg-surface-2/50">
                  <td className="td"><Link href={`/companies/${c.id}`} className="font-medium text-rose-300 hover:underline">{c.name}</Link>{c.domain && <div className="text-muted">{c.domain}</div>}</td>
                  <td className="td">{c.country ?? "—"}</td>
                  <td className="td">{c.industry ?? "—"}</td>
                  <td className="td">{c.companyType ?? "—"}</td>
                  <td className="td text-right">{deals}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
