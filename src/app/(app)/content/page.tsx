import Link from "next/link";
import { and, asc, desc, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { FileText } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Empty, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { SubmitButton } from "@/components/client-forms";
import { Visual } from "@/components/visual";
import { addContent } from "./actions";
import { CHANNEL_LABEL, STATUS_TONE } from "./labels";

export const metadata = { title: "Content" };

const TABS = [
  { key: "active", label: "In progress" },
  { key: "idea", label: "Ideas" },
  { key: "ready", label: "Ready to post" },
  { key: "posted", label: "Posted" },
];

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ client?: string; tab?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = sp.tab ?? "active";
  const c = schema.contentItems;
  const clientCond = sp.client === "ours" ? isNull(c.companyId) : sp.client ? eq(c.companyId, sp.client) : undefined;
  const statusCond = tab === "active" ? and(ne(c.status, "posted"), ne(c.status, "dropped")) : tab === "ready" ? eq(c.status, "ready") : eq(c.status, tab as "idea");
  const [items, clients] = await Promise.all([
    db.select({ item: c, client: schema.companies.name }).from(c).leftJoin(schema.companies, eq(c.companyId, schema.companies.id))
      .where(and(eq(c.orgId, user.orgId), clientCond, statusCond)).orderBy(asc(c.scheduledFor), desc(c.createdAt)).limit(120),
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(and(eq(schema.companies.orgId, user.orgId), isNotNull(schema.companies.clientStatus))).orderBy(asc(schema.companies.name)),
  ]);
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ ...(sp.client ? { client: sp.client } : {}), tab, ...o } as Record<string, string>);
    for (const [k, v] of Object.entries(o)) if (v === undefined) p.delete(k);
    return `/content?${p}`;
  };
  return (
    <div className="max-w-6xl">
      <PageHeader title="Content" subtitle="Posts, articles and ideas for you and for each client. The AI writes and designs; you review, download and post." />
      <div className="mb-5">
        <AiActions actions={[
          { label: "3 posts for me this week", prompt: "Write three LinkedIn posts for my personal profile this week in my voice, each a different format (story, practical tip, point of view), for the people in our ideal client profile. Save each as ready with a visual." },
          { label: "Ideas for every client", prompt: "For each active client, save three LinkedIn company-page post ideas with an angle, based on their website and recent news." },
          { label: "Turn an idea into a post", prompt: "Take my most recent content idea that has no draft yet, write the full post and design its visual." },
          { label: "Article outline", prompt: "Suggest an article for our website and LinkedIn about why established B2B companies in the Gulf lose deals because of an outdated website. Save it as an article draft with an outline and an intro." },
        ]} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map((t) => <Link key={t.key} href={href({ tab: t.key })} className={`chip ${tab === t.key ? "border-accent" : "text-muted"}`}>{t.label}</Link>)}
        <span className="mx-2 h-5 w-px bg-border" />
        <Link href={href({ client: undefined })} className={`chip ${!sp.client ? "border-accent" : "text-muted"}`}>Everything</Link>
        <Link href={href({ client: "ours" })} className={`chip ${sp.client === "ours" ? "border-accent" : "text-muted"}`}>Ours</Link>
        {clients.map((k) => <Link key={k.id} href={href({ client: k.id })} className={`chip ${sp.client === k.id ? "border-accent" : "text-muted"}`}>{k.name}</Link>)}
      </div>
      {items.length === 0 ? <div className="card"><Empty>Nothing here yet. Ask the AI above, or add an idea below.</Empty></div> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(({ item, client }) => (
            <Link key={item.id} href={`/content/${item.id}`} className="card block overflow-hidden transition-colors hover:border-accent/60">
              {item.visualSvg ? <Visual svg={item.visualSvg} name={item.title} className="aspect-[4/5] rounded-none border-0 object-cover" /> : (
                <div className="flex aspect-[4/5] items-center justify-center bg-surface-2/50 p-6 text-center text-sm text-muted"><FileText size={20} className="mr-2" />{item.angle?.slice(0, 160) ?? "No visual yet"}</div>
              )}
              <div className="p-4">
                <p className="line-clamp-2 font-medium">{item.title}</p>
                <p className="mt-2 flex flex-wrap gap-2 text-xs">
                  <Tag tone={STATUS_TONE[item.status]}>{item.status}</Tag>
                  <Tag>{CHANNEL_LABEL[item.channel]}</Tag>
                  <Tag>{client ?? "Ours"}</Tag>
                  {item.scheduledFor && <Tag>{new Date(`${item.scheduledFor}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</Tag>}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
      <section className="card mt-6 p-5">
        <h2 className="font-medium">Add an idea</h2>
        <form action={addContent} className="mt-3 grid gap-2 sm:grid-cols-[1fr_180px_180px_auto]">
          <input name="title" required placeholder="Working title" aria-label="Title" className="input" />
          <select name="channel" aria-label="Channel" className="input">{Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="companyId" aria-label="For" defaultValue={sp.client && sp.client !== "ours" ? sp.client : ""} className="input"><option value="">For us</option>{clients.map((k) => <option key={k.id} value={k.id}>For {k.name}</option>)}</select>
          <SubmitButton className="btn">Add</SubmitButton>
          <textarea name="angle" placeholder="The angle in a sentence or two (optional)" aria-label="Angle" rows={2} className="input sm:col-span-4" />
        </form>
      </section>
    </div>
  );
}
