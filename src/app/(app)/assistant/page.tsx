import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { relTime } from "@/lib/format";
import { PageHeader, Empty } from "@/components/ui";
import { UndoButton } from "@/components/undo-button";

export const metadata = { title: "Assistant" };

export default async function AssistantPage() {
  const user = await requireUser();
  const runs = await db.select().from(schema.aiRuns).where(and(eq(schema.aiRuns.orgId, user.orgId), eq(schema.aiRuns.userId, user.id))).orderBy(desc(schema.aiRuns.createdAt)).limit(30);
  const changes = runs.length
    ? await db.select().from(schema.aiChanges).where(inArray(schema.aiChanges.runId, runs.map((r) => r.id))).orderBy(schema.aiChanges.createdAt)
    : [];
  return (
    <div className="max-w-4xl">
      <PageHeader title="Assistant" subtitle="Everything your AI did, newest first. Any change can be undone. Use the bar below to ask or tell it anything." />
      {runs.length === 0 && <div className="card"><Empty>No AI activity yet. Try “Log my call with…” in the bar below.</Empty></div>}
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
    </div>
  );
}
