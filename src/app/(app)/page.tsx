import Link from "next/link";
import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { staleDeals, settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { daysSince, greeting } from "@/lib/format";
import { AiBar, AiButton } from "@/components/ai";
import { graph } from "@/lib/microsoft";

export const metadata = { title: "Home" };

type GraphEvent = { id: string; subject: string; start: { dateTime: string }; webLink: string; isOnlineMeeting?: boolean };

async function todaysMeetings(userId: string) {
  try {
    const start = new Date();
    const end = new Date();
    end.setHours(23, 59, 59);
    const r = await graph<{ value: GraphEvent[] }>(
      userId,
      `/me/calendarView?startDateTime=${start.toISOString()}&endDateTime=${end.toISOString()}&$select=subject,start,webLink,isOnlineMeeting&$orderby=start/dateTime&$top=5`,
      { headers: { Prefer: 'outlook.timezone="UTC"' } },
    );
    return r.value;
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const user = await requireUser();
  const s = settingsOf(user);
  const [stale, dueToday, drafts, meetings] = await Promise.all([
    staleDeals(user, 5),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.ownerId, user.id), isNull(schema.tasks.doneAt), lt(schema.tasks.dueAt, sql`date_trunc('day', now()) + interval '1 day'`))).orderBy(asc(schema.tasks.dueAt)).limit(5),
    db.select().from(schema.emailDrafts).where(and(eq(schema.emailDrafts.userId, user.id), eq(schema.emailDrafts.status, "draft"), gte(schema.emailDrafts.createdAt, sql`now() - interval '14 days'`))).limit(5),
    user.org.settings.integrations?.outlookCalendar !== false ? todaysMeetings(user.id) : Promise.resolve(null),
  ]);
  const first = user.name.split(" ")[0];
  const hour = new Date().getHours();

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center pt-6">
      <div className="orb" aria-hidden />
      <p className="mt-8 flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-1.5 text-sm">
        <span className="h-2 w-2 rounded-full bg-emerald-400" /> Your AI acts on its own · autopilot around {String(s.autopilotHour).padStart(2, "0")}:00
      </p>
      <h1 className="mt-6 text-center text-5xl font-semibold tracking-tight">
        {greeting(hour)}, <span className="bg-gradient-to-r from-rose-400 to-red-500 bg-clip-text text-transparent">{first}</span>
      </h1>
      <p className="mt-3 text-lg text-muted">Tell me what happened, or give me a job. I&apos;ll do the rest.</p>
      <div className="mt-8 w-full">
        <AiBar variant="hero" />
        <p className="mt-3 text-center text-xs text-muted">
          Your AI saves CRM changes on its own and you can undo any of them. Emails wait for your tap. Paste a transcript with +.
        </p>
      </div>

      <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
        <AiButton
          className="card flex items-center gap-3 px-5 py-4 text-left hover:border-amber-400/50"
          label={`Revive ${stale.length} quiet deal${stale.length === 1 ? "" : "s"}`}
          prompt={`Look at my open deals that have gone quiet for ${s.staleDays}+ days. For each, read its history, then draft a short, specific follow-up email and create a follow-up task. Tell me what you drafted.`}
        />
        <AiButton
          className="card flex items-center gap-3 px-5 py-4 text-left hover:border-sky-400/50"
          label="Plan my day"
          prompt="Plan my day: look at my tasks due today or overdue, deals that are closing soon or going stale, and email drafts waiting for me. Give me a short ordered list of what to do first and why."
        />
      </div>

      {meetings && meetings.length > 0 && (
        <section className="card mt-4 w-full p-5">
          <h2 className="mb-3 font-medium">Today in Outlook <span className="text-muted">{meetings.length}</span></h2>
          <ul className="space-y-2">
            {meetings.map((m) => (
              <li key={m.id} className="flex items-center justify-between text-sm">
                <a href={m.webLink} target="_blank" rel="noreferrer" className="hover:underline">{m.subject}</a>
                <span className="text-muted">{new Date(m.start.dateTime + "Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stale.length > 0 && (
        <section className="card mt-4 w-full p-5">
          <h2 className="mb-3 font-medium">Going stale <span className="text-muted">{stale.length}</span></h2>
          <ul className="divide-y divide-border">
            {stale.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                <Link href={`/deals/${d.id}`} className="flex items-center gap-3 hover:underline">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  {d.title} <span className="text-muted">· {d.companyName ? `${d.companyName} · ` : ""}{stageLabel(s, d.stage)}</span>
                </Link>
                <span className="shrink-0 text-amber-300">{daysSince(d.lastActivityAt)} days quiet</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(dueToday.length > 0 || drafts.length > 0) && (
        <section className="mt-4 grid w-full gap-4 sm:grid-cols-2">
          <div className="card p-5">
            <h2 className="mb-3 font-medium">Due today <span className="text-muted">{dueToday.length}</span></h2>
            <ul className="space-y-2 text-sm">
              {dueToday.map((t) => <li key={t.id}><Link href="/tasks" className="hover:underline">{t.title}</Link></li>)}
              {dueToday.length === 0 && <li className="text-muted">Nothing due.</li>}
            </ul>
          </div>
          <div className="card p-5">
            <h2 className="mb-3 font-medium">Emails waiting for your tap <span className="text-muted">{drafts.length}</span></h2>
            <ul className="space-y-2 text-sm">
              {drafts.map((d) => <li key={d.id}><Link href={`/inbox?folder=drafts`} className="hover:underline">{d.subject || "(no subject)"} <span className="text-muted">to {d.to}</span></Link></li>)}
              {drafts.length === 0 && <li className="text-muted">No drafts.</li>}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
