import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { ExternalLink, FileText, Mail, Phone, StickyNote, Users, Video, Sparkles } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { daysSince, fullName, money, relTime, shortDate } from "@/lib/format";
import { recentTeamsMeetings } from "@/lib/m365";
import { PageHeader, PriorityBadge, StageBadge, Tag } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { DealFields, Field } from "@/components/forms";
import { FileUpload, SubmitButton, TaskCheckbox, TaskMenu } from "@/components/client-forms";
import { addNote, createTask, updateDeal } from "../../actions";
import { importTranscript } from "../../m365-actions";

const ICON = { note: StickyNote, email: Mail, call: Phone, meeting: Users, stage: Sparkles, ai: Sparkles, file: FileText, transcript: Video };

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const s = settingsOf(user);
  const deal = await db.query.deals.findFirst({ where: visible(user, schema.deals.orgId, schema.deals.ownerId, eq(schema.deals.id, id)) });
  if (!deal) notFound();

  const [company, contact, acts, openTasks, companies, contacts, meetings] = await Promise.all([
    deal.companyId ? db.query.companies.findFirst({ where: eq(schema.companies.id, deal.companyId) }) : null,
    deal.contactId ? db.query.contacts.findFirst({ where: eq(schema.contacts.id, deal.contactId) }) : null,
    db.select().from(schema.activities).where(eq(schema.activities.dealId, id)).orderBy(desc(schema.activities.occurredAt)).limit(100),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.dealId, id), isNull(schema.tasks.doneAt))).orderBy(asc(schema.tasks.dueAt)),
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
    db.select({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName }).from(schema.contacts).where(visible(user, schema.contacts.orgId, schema.contacts.ownerId)).orderBy(asc(schema.contacts.firstName)),
    s.integrations.teams ? recentTeamsMeetings(user.id).catch(() => null) : Promise.resolve(null),
  ]);
  const idx = s.stages.findIndex((x) => x.key === deal.stage);
  const contract = s.stages[idx]?.kind === "won" ? await db.query.contracts.findFirst({ where: eq(schema.contracts.dealId, id) }) : undefined;
  const quiet = daysSince(deal.lastActivityAt) ?? 0;

  return (
    <>
      <PageHeader
        title={deal.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-3">
            <StageBadge label={stageLabel(s, deal.stage)} index={Math.max(idx, 0)} />
            <PriorityBadge p={deal.priority} />
            <span>{money(deal.value, deal.currency)}</span>
            {company && <Link href={`/companies/${company.id}`} className="text-rose-300 hover:underline">{company.name}</Link>}
            {contact && <Link href={`/contacts/${contact.id}`} className="text-rose-300 hover:underline">{fullName(contact)}</Link>}
            {s.stages[idx]?.kind === "open" && quiet >= s.staleDays && <Tag tone="warn">Stale · {quiet} days</Tag>}
          </span>
        }
      />
      <AiActions
        actions={[
          { label: "Summarise this deal", prompt: `Summarise the deal "${deal.title}" (id ${deal.id}): where it stands, what was promised, risks, and the best next step.` },
          { label: "Draft a follow-up", prompt: `Draft a short, specific follow-up email for the deal "${deal.title}" (id ${deal.id}) to its main contact, based on the latest activity.` },
          { label: "Set next step and tasks", prompt: `Look at the history of the deal "${deal.title}" (id ${deal.id}) and set a clear next step with a date, plus follow-up tasks.` },
        ]}
      />

      {s.stages[idx]?.kind === "won" && (
        <p className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm">
          {contract ? (
            <>This deal has a contract. <Link href={`/contracts/${contract.id}`} className="font-medium text-rose-300 hover:underline">See its payments</Link></>
          ) : (
            <>This deal is won. Set up its contract and payment split so the CRM can track what is due. <Link href={`/contracts/new?dealId=${deal.id}`} className="btn-primary">Create the contract</Link></>
          )}
        </p>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-4 font-medium">Log what happened</h2>
            <form action={addNote} className="space-y-3">
              <input type="hidden" name="dealId" value={deal.id} />
              {deal.contactId && <input type="hidden" name="contactId" value={deal.contactId} />}
              <div className="flex gap-2">
                <select name="type" className="input w-36" aria-label="Type">
                  <option value="note">Note</option><option value="call">Call</option><option value="meeting">Meeting</option><option value="email">Email</option>
                </select>
                <input name="body" required placeholder="Write a note, or use the AI bar for a full update" className="input" />
                <SubmitButton>Log</SubmitButton>
              </div>
            </form>
          </section>

          <section className="card p-5">
            <h2 className="mb-4 font-medium">Timeline</h2>
            {acts.length === 0 && <p className="text-sm text-muted">Nothing logged yet.</p>}
            <ol className="space-y-4">
              {acts.map((a) => {
                const Icon = ICON[a.type] ?? StickyNote;
                return (
                  <li key={a.id} className="flex gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted"><Icon size={15} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">
                        <span className="font-medium capitalize">{a.type}</span>
                        {a.subject && <> · {a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="text-rose-300 hover:underline">{a.subject} <ExternalLink size={12} className="inline" /></a> : a.subject}</>}
                        <span className="text-muted"> · {relTime(a.occurredAt)}</span>
                      </p>
                      {a.body && (
                        a.type === "transcript" ? (
                          <details className="mt-1 text-sm text-muted"><summary className="cursor-pointer">Show transcript</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap font-sans">{a.body}</pre></details>
                        ) : (
                          <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{a.body.length > 1200 ? a.body.slice(0, 1200) + "…" : a.body}</p>
                        )
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-medium">Next step</h2>
            <p className="text-sm">{deal.nextStep ?? <span className="text-muted">None set.</span>}</p>
            {deal.nextStepDate && <p className="mt-1 text-sm text-muted">{shortDate(deal.nextStepDate)}</p>}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-medium">Tasks <span className="text-muted">{openTasks.length}</span></h2>
            <ul className="mb-4 space-y-3">
              {openTasks.map((t) => (
                <li key={t.id} className="flex items-start gap-3 text-sm">
                  <TaskCheckbox id={t.id} done={false} label={t.title} />
                  <div className="flex-1">{t.title}<div className="text-muted">{t.dueAt ? relTime(t.dueAt) : "No date"}</div></div>
                  <TaskMenu id={t.id} />
                </li>
              ))}
            </ul>
            <form action={createTask} className="flex gap-2">
              <input type="hidden" name="dealId" value={deal.id} />
              <input name="title" required placeholder="New task" className="input" />
              <input name="dueAt" type="datetime-local" className="input w-48" aria-label="Due" />
              <SubmitButton className="btn">Add</SubmitButton>
            </form>
          </section>

          {s.integrations.oneDrive && (
            <section className="card p-5">
              <h2 className="mb-3 font-medium">Files</h2>
              <ul className="mb-3 space-y-1 text-sm">
                {acts.filter((a) => a.type === "file").map((a) => (
                  <li key={a.id}><a href={a.url ?? "#"} target="_blank" rel="noreferrer" className="text-rose-300 hover:underline">{a.subject}</a></li>
                ))}
              </ul>
              <FileUpload dealId={deal.id} />
            </section>
          )}

          {s.integrations.teams && (
            <section className="card p-5">
              <h2 className="mb-1 font-medium">Teams meetings</h2>
              <p className="mb-3 text-sm text-muted">File a meeting transcript onto this deal. The AI logs a summary, next step and tasks.</p>
              {meetings === null && <p className="text-sm text-muted">Sign in with Microsoft to see your Teams meetings.</p>}
              {meetings?.length === 0 && <p className="text-sm text-muted">No Teams meetings in the last 14 days.</p>}
              <ul className="space-y-2">
                {meetings?.slice(0, 6).map((m) => (
                  <li key={m.id}>
                    <form action={importTranscript} className="flex items-center justify-between gap-3 text-sm">
                      <input type="hidden" name="dealId" value={deal.id} />
                      <input type="hidden" name="joinUrl" value={m.onlineMeeting!.joinUrl!} />
                      <input type="hidden" name="subject" value={m.subject} />
                      <span className="min-w-0 truncate">{m.subject} <span className="text-muted">· {shortDate(m.start.dateTime)}</span></span>
                      <SubmitButton className="btn-ghost shrink-0">Import</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <details className="card p-5">
            <summary className="cursor-pointer font-medium">Edit deal details</summary>
            <form action={updateDeal} className="mt-4 space-y-4">
              <input type="hidden" name="id" value={deal.id} />
              <DealFields deal={deal} settings={s} companies={companies} contacts={contacts} />
              <SubmitButton>Save</SubmitButton>
            </form>
          </details>
          <Field label="Created">
            <p className="text-sm text-muted">{shortDate(deal.createdAt)}{deal.closedAt ? ` · closed ${shortDate(deal.closedAt)}` : ""}</p>
          </Field>
        </div>
      </div>
    </>
  );
}
