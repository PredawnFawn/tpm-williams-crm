import Link from "next/link";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Empty, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { SubmitButton } from "@/components/client-forms";
import { addClient } from "./actions";

export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  const user = await requireUser();
  const today = new Date().toISOString().slice(0, 10);
  const c = schema.companies;
  const [clients, others] = await Promise.all([
    db.select({
      id: c.id, name: c.name, domain: c.domain, status: c.clientStatus,
      open: sql<number>`(select count(*)::int from client_cards k where k.company_id = "companies"."id" and k.column <> 'done')`,
      late: sql<number>`(select count(*)::int from client_cards k where k.company_id = "companies"."id" and k.column <> 'done' and k.due_date < ${today})`,
      waiting: sql<number>`(select count(*)::int from client_cards k where k.company_id = "companies"."id" and k.column = 'waiting')`,
      next: sql<string | null>`(select k.title || ' · ' || coalesce(to_char(k.due_date, 'DD Mon'), 'no date') from client_cards k where k.company_id = "companies"."id" and k.column <> 'done' order by k.due_date nulls last, k.position limit 1)`,
    }).from(c).where(and(eq(c.orgId, user.orgId), isNotNull(c.clientStatus))).orderBy(sql`case ${c.clientStatus} when 'active' then 0 when 'paused' then 1 else 2 end`, asc(c.name)),
    db.select({ id: c.id, name: c.name }).from(c).where(and(eq(c.orgId, user.orgId), isNull(c.clientStatus))).orderBy(asc(c.name)).limit(500),
  ]);
  return (
    <div className="max-w-6xl">
      <PageHeader title="Clients" subtitle="One board per client: what is in the backlog, being done, waiting on them, and done." />
      <div className="mb-6">
        <AiActions actions={[
          { label: "What's due this week?", prompt: "Go through every client board and tell me what is due or late this week, client by client, and what is waiting on the client." },
          { label: "Turn my emails into cards", prompt: "Read my last 3 days of email with clients and add any new requests, deliverables or agreed actions as cards on the right client's board. Skip anything already on a board." },
          { label: "Plan next month", prompt: "For each active client, plan next month: add cards for the recurring deliverables (LinkedIn posts, monthly report, monthly call) and anything else their board suggests, with due dates." },
        ]} />
      </div>
      {clients.length === 0 ? (
        <div className="card"><Empty>No clients yet. Add your first one below, or win a deal and the AI makes them a client.</Empty></div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((k) => (
            <Link key={k.id} href={`/clients/${k.id}`} className={`card block p-5 transition-colors hover:border-accent/60 ${k.status === "former" ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold">{k.name}</p>
                  {k.domain && <p className="truncate text-sm text-muted">{k.domain}</p>}
                </div>
                {k.status !== "active" && <Tag>{k.status}</Tag>}
              </div>
              <div className="mt-4 flex flex-wrap gap-2 text-sm">
                <Tag>{k.open} open</Tag>
                {k.late > 0 && <Tag tone="bad">{k.late} late</Tag>}
                {k.waiting > 0 && <Tag tone="warn">{k.waiting} waiting on them</Tag>}
              </div>
              <p className="mt-3 truncate text-sm text-muted">{k.next ? `Next: ${k.next}` : "Nothing planned"}</p>
            </Link>
          ))}
        </div>
      )}
      <section className="card mt-6 p-5">
        <h2 className="font-medium">Add a client</h2>
        <form action={addClient} className="mt-3 flex flex-wrap items-center gap-2">
          <select name="companyId" defaultValue="" aria-label="Existing company" className="input max-w-64">
            <option value="">Pick an existing company…</option>
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <span className="text-sm text-muted">or a new one</span>
          <input name="name" placeholder="Company name" aria-label="New company name" className="input max-w-52" />
          <input name="domain" placeholder="website.com" aria-label="Website" className="input max-w-44" />
          <SubmitButton className="btn">Add client</SubmitButton>
        </form>
      </section>
    </div>
  );
}
