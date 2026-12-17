import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { listMail } from "@/lib/mail";
import { isGoogle, mailName } from "@/lib/brand";
import { fullName, relTime } from "@/lib/format";
import { AiActions } from "@/components/ai";
import { ClientBoard } from "@/components/client-board";
import { SubmitButton } from "@/components/client-forms";
import { addCard, setClientStatus } from "../actions";

export const metadata = { title: "Client" };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const company = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), eq(schema.companies.id, id)) });
  if (!company) notFound();
  const [cards, people, deals, content] = await Promise.all([
    db.select().from(schema.clientCards).where(eq(schema.clientCards.companyId, id)).orderBy(asc(schema.clientCards.position)),
    db.select().from(schema.contacts).where(eq(schema.contacts.companyId, id)).orderBy(asc(schema.contacts.firstName)).limit(20),
    db.select().from(schema.deals).where(eq(schema.deals.companyId, id)).orderBy(desc(schema.deals.updatedAt)).limit(5),
    db.select().from(schema.contentItems).where(eq(schema.contentItems.companyId, id)).orderBy(desc(schema.contentItems.createdAt)).limit(6),
  ]);
  const emails = company.domain && user.org.settings.integrations?.outlookMail !== false
    ? await listMail(user.id, "all", isGoogle ? `from:${company.domain} OR to:${company.domain}` : company.domain).catch(() => null)
    : null;
  const today = new Date().toISOString().slice(0, 10);
  const name = company.name;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/clients" className="text-sm text-muted hover:text-foreground">Clients</Link>
          <h1 className="text-4xl font-semibold tracking-tight">{name}</h1>
          <p className="mt-1 text-sm text-muted">
            {company.domain ? <a href={`https://${company.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{company.domain}</a> : "No website"} ·{" "}
            <Link href={`/companies/${company.id}`} className="hover:underline">Company record</Link>
          </p>
        </div>
        <form action={setClientStatus.bind(null, company.id)} className="flex items-center gap-2">
          <select name="status" defaultValue={company.clientStatus ?? ""} aria-label="Client status" className="input w-36">
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="former">Former</option>
            <option value="">Not a client</option>
          </select>
          <SubmitButton className="btn">Save</SubmitButton>
        </form>
      </div>

      <div className="mb-4">
        <AiActions actions={[
          { label: "Plan this month", prompt: `Plan this month's work for ${name} (company id ${company.id}): look at their board, emails and content, then add cards for the deliverables, content and meetings still missing, with due dates.` },
          { label: "Cards from their emails", prompt: `Read my recent emails with ${name}${company.domain ? ` (${company.domain})` : ""} and add any requests, feedback to act on or agreed actions as cards on their board (company id ${company.id}). Put things we wait for from them in "waiting". Skip anything already on the board.` },
          { label: "LinkedIn ideas for them", prompt: `Suggest four LinkedIn company-page posts for ${name} (company id ${company.id}). Check their website and recent news first. Save each as a content idea with an angle, and design a visual for the best one.` },
          { label: "Status update email", prompt: `Draft a short weekly status email to my main contact at ${name}: what we finished this week, what we are doing next, and what we are waiting for from them, based on their board.` },
        ]} />
      </div>

      <ClientBoard cards={cards} today={today} />

      <form action={addCard.bind(null, company.id)} className="card mt-4 flex flex-wrap items-center gap-2 p-3">
        <input name="title" required placeholder="Add a card…" aria-label="New card" className="input min-w-60 flex-1" />
        <select name="kind" aria-label="Kind" className="input w-36"><option value="task">Task</option><option value="deliverable">Deliverable</option><option value="content">Content</option><option value="meeting">Meeting</option></select>
        <select name="column" aria-label="Column" defaultValue="todo" className="input w-40"><option value="backlog">Backlog</option><option value="todo">To do</option><option value="doing">Doing</option><option value="waiting">Waiting on client</option></select>
        <input name="dueDate" type="date" aria-label="Due date" className="input w-40" />
        <SubmitButton className="btn">Add</SubmitButton>
      </form>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <section className="card p-5">
          <h2 className="mb-3 font-medium">People</h2>
          {people.length === 0 ? <p className="text-sm text-muted">No contacts yet.</p> : (
            <ul className="space-y-2 text-sm">
              {people.map((p) => (
                <li key={p.id}><Link href={`/contacts/${p.id}`} className="hover:underline">{fullName(p)}</Link> <span className="text-muted">{p.jobTitle ?? ""}{p.email ? ` · ${p.email}` : ""}</span></li>
              ))}
            </ul>
          )}
          {deals.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 text-sm font-medium">Deals</h3>
              <ul className="space-y-1 text-sm">{deals.map((d) => <li key={d.id}><Link href={`/deals/${d.id}`} className="hover:underline">{d.title}</Link></li>)}</ul>
            </>
          )}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-medium">Recent email <span className="text-muted">{mailName}</span></h2>
          {emails === null ? <p className="text-sm text-muted">{company.domain ? `Couldn't read ${mailName} right now.` : "Add the client's website on the company record to see their emails here."}</p>
            : emails.length === 0 ? <p className="text-sm text-muted">No emails with {company.domain} lately.</p> : (
            <ul className="space-y-2 text-sm">
              {emails.slice(0, 8).map((m) => (
                <li key={m.id} className="min-w-0">
                  <Link href={`/inbox?folder=all&id=${m.id}`} className="block truncate hover:underline">{m.subject || "(no subject)"}</Link>
                  <span className="text-muted">{m.from?.emailAddress.name} · {relTime(m.receivedDateTime)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 flex items-center justify-between font-medium">Content <Link href={`/content?client=${company.id}`} className="text-sm text-muted hover:text-foreground">All</Link></h2>
          {content.length === 0 ? <p className="text-sm text-muted">No content ideas yet. Ask for LinkedIn ideas above.</p> : (
            <ul className="space-y-2 text-sm">{content.map((c) => <li key={c.id} className="flex justify-between gap-2"><Link href={`/content/${c.id}`} className="truncate hover:underline">{c.title}</Link><span className="shrink-0 text-muted">{c.status}</span></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
