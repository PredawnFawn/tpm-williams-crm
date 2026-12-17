import Link from "next/link";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { relTime } from "@/lib/format";
import { PageHeader, Tabs, Empty } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { copyTemplate, deleteTemplate } from "../actions";

export const metadata = { title: "Templates" };
const t = schema.templates;

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const user = await requireUser();
  const { tab = "all", q } = await searchParams;
  const rows = await db.select().from(t).where(and(
    eq(t.orgId, user.orgId),
    or(eq(t.scope, "team"), eq(t.ownerId, user.id)),
    tab === "team" ? eq(t.scope, "team") : tab === "yours" ? eq(t.scope, "personal") : undefined,
    q ? or(ilike(t.name, `%${q}%`), ilike(t.body, `%${q}%`)) : undefined,
  )).orderBy(asc(t.category), asc(t.name));
  const cats = [...new Set(rows.map((r) => r.category))];
  return (
    <>
      <PageHeader title="Templates" subtitle={<>Emails and snippets for the moments that come up every week. Placeholders such as {"{{first_name}}"} fill in from the deal. Admins keep the team&apos;s library; you can keep your own.</>}>
        <Link href="/templates/edit" className="btn-primary"><Plus size={16} /> New template</Link>
      </PageHeader>
      <AiActions actions={[{ label: "Write one with AI", prompt: "Suggest three email templates TPM Williams (cost consultancy and project management) would reuse most, based on my deals and recent emails. Show each with subject and body using placeholders like {{first_name}} and {{project}}. I will save the ones I like." }]} />
      <div className="my-5 flex flex-wrap gap-3">
        <Tabs active={tab} items={[{ key: "all", label: "All" }, { key: "team", label: "Team" }, { key: "yours", label: "Yours" }].map((x) => ({ ...x, href: `/templates?tab=${x.key}` }))} />
        <form className="flex-1"><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={q ?? ""} placeholder="Find a template" aria-label="Find a template" className="input" /></form>
      </div>
      {rows.length === 0 && <div className="card"><Empty>No templates yet.</Empty></div>}
      {cats.map((cat) => (
        <section key={cat} className="mb-6">
          <h2 className="mb-3 font-medium">{cat} <span className="text-muted">{rows.filter((r) => r.category === cat).length}</span></h2>
          <div className="space-y-3">
            {rows.filter((r) => r.category === cat).map((r) => {
              const canEdit = r.scope === "team" ? user.role === "admin" : r.ownerId === user.id;
              return (
                <article key={r.id} className="card flex flex-wrap items-start justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{r.name} {r.scope === "team" && <span className="badge ml-1 bg-teal-500/15 text-teal-300">Team</span>}</h3>
                    <p className="mt-1 text-sm">{r.subject}</p>
                    <details className="mt-1 text-sm text-muted">
                      <summary className="cursor-pointer">{r.body.slice(0, 140)}{r.body.length > 140 ? "…" : ""}</summary>
                      <p className="mt-2 whitespace-pre-wrap">{r.body}</p>
                    </details>
                    <p className="mt-2 text-xs text-muted">{r.usedCount ? `Used ${r.usedCount} times` : "Not used yet"} · changed {relTime(r.updatedAt)}</p>
                  </div>
                  <div className="flex gap-2">
                    {canEdit && <Link href={`/templates/edit?id=${r.id}`} className="btn">Edit</Link>}
                    {r.scope === "team" && <form action={copyTemplate.bind(null, r.id)}><button className="btn-ghost">Copy to yours</button></form>}
                    {canEdit && <form action={deleteTemplate.bind(null, r.id)}><button className="btn-ghost text-red-300">Delete</button></form>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
