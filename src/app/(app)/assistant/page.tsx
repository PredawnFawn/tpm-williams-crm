import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { relTime } from "@/lib/format";
import { PageHeader, Empty } from "@/components/ui";
import { UndoButton } from "@/components/undo-button";
import { Chat } from "@/components/chat";
import { brand } from "@/lib/brand";

const SUGGESTIONS = brand.modules.clients
  ? [
      { label: "Research my ideal clients", prompt: "Research 15 companies that match our ideal clients in the Company brain, in Dubai and Abu Dhabi. Check each company's website, find the owner or managing director where you can, and add them as leads with a note on why each fits." },
      { label: "Write outreach for new leads", prompt: "Find leads in the first pipeline stage that have a contact with an email and no email sent yet. Draft a personal first email to each in our outbound style. Show me the list when done." },
      { label: "What do I need to do today?", prompt: "What do I need to do today? Go through my tasks, client boards, drafts waiting for me and deals needing a follow-up, and give me a short prioritised list." },
      { label: "3 LinkedIn posts for this week", prompt: "Suggest three LinkedIn posts for me this week, in my voice, about modernising how B2B companies show up online. Save each as a draft with a visual." },
      { label: "Plan this month for a client", prompt: "Plan this month's work for one of my active clients: pick the client with the fewest open cards and add cards for the deliverables and content they need." },
    ]
  : [
      { label: "Review my pipeline", prompt: "Review my pipeline: what needs attention this week, which deals are stale, and what should I do next on each?" },
      { label: "Research a prospect", prompt: "Research a company I'm about to meet. Ask me which one first." },
      { label: "Draft follow-ups", prompt: "Find deals that need a follow-up and draft the emails." },
    ];

export const metadata = { title: "Assistant" };

export default async function AssistantPage() {
  const user = await requireUser();
  const runs = await db.select().from(schema.aiRuns).where(and(eq(schema.aiRuns.orgId, user.orgId), eq(schema.aiRuns.userId, user.id))).orderBy(desc(schema.aiRuns.createdAt)).limit(30);
  const changes = runs.length
    ? await db.select().from(schema.aiChanges).where(inArray(schema.aiChanges.runId, runs.map((r) => r.id))).orderBy(schema.aiChanges.createdAt)
    : [];
  return (
    <div className="mx-auto max-w-3xl">
      <Chat suggestions={SUGGESTIONS} firstName={user.name.split(" ")[0]} apiOn={Boolean(process.env.ANTHROPIC_API_KEY)} />
      <details className="mt-10">
        <summary className="cursor-pointer text-sm text-muted">Everything your AI did, newest first</summary>
      <PageHeader title="AI activity" subtitle="Any change can be undone." />
      {runs.length === 0 && <div className="card"><Empty>No AI activity yet. Ask it something above.</Empty></div>}
      <div className="space-y-4">
        {runs.map((r) => {
          const cs = changes.filter((c) => c.runId === r.id);
          return (
            <article key={r.id} className="card p-5">
              <p className="flex justify-between gap-3 text-sm text-muted">
                <span className="line-clamp-2">{r.source === "autopilot" ? "Autopilot" : r.source === "teams" ? "From Claude / Teams" : "You"}: {r.prompt}</span>
                <span className="shrink-0">{relTime(r.createdAt)}</span>
              </p>
              {r.reply && <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{r.reply}</p>}
              {cs.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
                  {cs.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3">
                      <span className={c.undoneAt ? "text-muted line-through" : ""}>{c.summary}</span>
                      {!c.undoneAt && <UndoButton changeId={c.id} />}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>
      </details>
    </div>
  );
}
