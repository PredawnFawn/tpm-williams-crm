import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { fullName, money, relTime } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { ContactFields } from "@/components/entity-fields";
import { SubmitButton } from "@/components/client-forms";
import { addNote, updateContact } from "../../actions";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const s = settingsOf(user);
  const c = await db.query.contacts.findFirst({ where: visible(user, schema.contacts.orgId, schema.contacts.ownerId, eq(schema.contacts.id, id)) });
  if (!c) notFound();
  const [companies, deals, acts] = await Promise.all([
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
    db.select().from(schema.deals).where(visible(user, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.contactId, id))).orderBy(desc(schema.deals.lastActivityAt)),
    db.select().from(schema.activities).where(eq(schema.activities.contactId, id)).orderBy(desc(schema.activities.occurredAt)).limit(50),
  ]);
  const name = fullName(c);
  return (
    <>
      <PageHeader title={name} subtitle={[c.jobTitle, companies.find((x) => x.id === c.companyId)?.name, c.email].filter(Boolean).join(" · ")} />
      <AiActions
        actions={[
          { label: "Brief me on this person", prompt: `Brief me on the contact ${name} (id ${c.id}): their deals, what we last discussed and what I owe them.` },
          { label: "Draft a check-in email", prompt: `Draft a short, friendly check-in email to ${name} (id ${c.id}${c.email ? `, ${c.email}` : ""}) based on our history.` },
        ]}
      />
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-medium">Deals <span className="text-muted">{deals.length}</span></h2>
            <ul className="divide-y divide-border text-sm">
              {deals.map((d) => (
                <li key={d.id} className="flex justify-between py-2">
                  <Link href={`/deals/${d.id}`} className="text-rose-300 hover:underline">{d.title}</Link>
                  <span className="text-muted">{stageLabel(s, d.stage)} · {money(d.value, s.currency)}</span>
                </li>
              ))}
              {deals.length === 0 && <li className="text-muted">No deals yet.</li>}
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="mb-3 font-medium">History</h2>
            <form action={addNote} className="mb-4 flex gap-2">
              <input type="hidden" name="contactId" value={c.id} />
              <input name="body" required placeholder="Log a note about this person" className="input" />
              <SubmitButton>Log</SubmitButton>
            </form>
            <ol className="space-y-3 text-sm">
              {acts.map((a) => (
                <li key={a.id}>
                  <span className="font-medium capitalize">{a.type}</span>{a.subject && ` · ${a.subject}`}<span className="text-muted"> · {relTime(a.occurredAt)}</span>
                  {a.body && <p className="mt-0.5 whitespace-pre-wrap text-muted">{a.body.slice(0, 600)}</p>}
                </li>
              ))}
              {acts.length === 0 && <li className="text-muted">Nothing logged yet.</li>}
            </ol>
          </section>
        </div>
        <form action={updateContact} className="card h-fit space-y-4 p-5">
          <h2 className="font-medium">Details</h2>
          <input type="hidden" name="id" value={c.id} />
          <ContactFields contact={c} companies={companies} />
          <SubmitButton>Save</SubmitButton>
        </form>
      </div>
    </>
  );
}
