import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { fullName, money } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { CompanyFields } from "@/components/entity-fields";
import { SubmitButton } from "@/components/client-forms";
import { updateCompany } from "../../actions";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const s = settingsOf(user);
  const c = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), eq(schema.companies.id, id)) });
  if (!c) notFound();
  const [deals, people] = await Promise.all([
    db.select().from(schema.deals).where(visible(user, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.companyId, id))).orderBy(desc(schema.deals.lastActivityAt)),
    db.select().from(schema.contacts).where(visible(user, schema.contacts.orgId, schema.contacts.ownerId, eq(schema.contacts.companyId, id))),
  ]);
  return (
    <>
      <PageHeader title={c.name} subtitle={[c.domain, c.country, c.industry].filter(Boolean).join(" · ")} />
      <AiActions actions={[{ label: "Brief me on this account", prompt: `Brief me on the company ${c.name} (id ${c.id}): people, deals, history and the best next move.` }]} />
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-medium">Deals <span className="text-muted">{deals.length}</span></h2>
            <ul className="divide-y divide-border text-sm">
              {deals.map((d) => (
                <li key={d.id} className="flex justify-between py-2">
                  <Link href={`/deals/${d.id}`} className="text-rose-300 hover:underline">{d.title}</Link>
                  <span className="text-muted">{stageLabel(s, d.stage)} · {money(d.value, d.currency)}</span>
                </li>
              ))}
              {deals.length === 0 && <li className="text-muted">No deals yet.</li>}
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="mb-3 font-medium">People <span className="text-muted">{people.length}</span></h2>
            <ul className="divide-y divide-border text-sm">
              {people.map((p) => (
                <li key={p.id} className="flex justify-between py-2">
                  <Link href={`/contacts/${p.id}`} className="text-rose-300 hover:underline">{fullName(p)}</Link>
                  <span className="text-muted">{p.jobTitle ?? p.email ?? ""}</span>
                </li>
              ))}
              {people.length === 0 && <li className="text-muted">No contacts yet.</li>}
            </ul>
          </section>
        </div>
        <form action={updateCompany} className="card h-fit space-y-4 p-5">
          <h2 className="font-medium">Details</h2>
          <input type="hidden" name="id" value={c.id} />
          <CompanyFields company={c} />
          <SubmitButton>Save</SubmitButton>
        </form>
      </div>
    </>
  );
}
