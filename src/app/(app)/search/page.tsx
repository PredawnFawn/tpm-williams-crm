import Link from "next/link";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { fullName } from "@/lib/format";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Search" };
const { deals, contacts, companies } = schema;

function Section({ title, items }: { title: string; items: { href: string; label: string }[] }) {
  return items.length ? (
      <section className="card mb-4 p-5">
        <h2 className="mb-2 font-medium">{title} <span className="text-muted">{items.length}</span></h2>
        <ul className="space-y-1.5 text-sm">{items.map((i) => <li key={i.href}><Link href={i.href} className="text-rose-300 hover:underline">{i.label}</Link></li>)}</ul>
      </section>
    ) : null;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = ((await searchParams).q ?? "").trim();
  const like = `%${q}%`;
  const [d, c, co] = q
    ? await Promise.all([
        db.select({ id: deals.id, title: deals.title }).from(deals).where(visible(user, deals.orgId, deals.ownerId, or(ilike(deals.title, like), ilike(deals.nextStep, like)))).limit(20),
        db.select().from(contacts).where(visible(user, contacts.orgId, contacts.ownerId, or(ilike(sql`${contacts.firstName} || ' ' || coalesce(${contacts.lastName}, '')`, like), ilike(contacts.email, like)))).limit(20),
        db.select({ id: companies.id, name: companies.name }).from(companies).where(and(eq(companies.orgId, user.orgId), or(ilike(companies.name, like), ilike(companies.domain, like)))).limit(20),
      ])
    : [[], [], []];
  return (
    <div className="max-w-3xl">
      <PageHeader title="Search" />
      <form className="mb-6"><input name="q" defaultValue={q} autoFocus placeholder="Search deals, people and companies" aria-label="Search" className="input py-3 text-base" /></form>
      <Section title="Deals" items={d.map((x) => ({ href: `/deals/${x.id}`, label: x.title }))} />
      <Section title="People" items={c.map((x) => ({ href: `/contacts/${x.id}`, label: `${fullName(x)}${x.email ? ` · ${x.email}` : ""}` }))} />
      <Section title="Companies" items={co.map((x) => ({ href: `/companies/${x.id}`, label: x.name }))} />
      {q && !d.length && !c.length && !co.length && <p className="text-muted">Nothing found for “{q}”.</p>}
    </div>
  );
}
