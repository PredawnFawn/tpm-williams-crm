import Link from "next/link";
import { Mail, Phone, CheckSquare, Users } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listTasks } from "@/lib/queries";
import { relTime } from "@/lib/format";
import { PageHeader, Stat, Empty } from "@/components/ui";
import { AiButton } from "@/components/ai";
import { SubmitButton, TaskCheckbox, TaskMenu } from "@/components/client-forms";
import { createTask } from "../actions";

export const metadata = { title: "Tasks" };
const ICON = { email: Mail, call: Phone, todo: CheckSquare, meeting: Users };

export default async function TasksPage() {
  const user = await requireUser();
  const rows = await listTasks(user);
  const now = new Date().getTime();
  const endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);
  const groups = {
    Overdue: rows.filter((r) => r.task.dueAt && r.task.dueAt.getTime() < now),
    Today: rows.filter((r) => r.task.dueAt && r.task.dueAt.getTime() >= now && r.task.dueAt <= endOfDay),
    Later: rows.filter((r) => r.task.dueAt && r.task.dueAt > endOfDay),
    "No date": rows.filter((r) => !r.task.dueAt),
  };
  return (
    <>
      <PageHeader title="Tasks" subtitle="You get an email reminder in Outlook when each one is due.">
        <AiButton label="Let the AI work through them" prompt="Work through my open tasks: for each email-type task, read the deal history and draft the email; for the others, tell me the quickest way to finish. Do not mark anything done unless you actually completed it." />
      </PageHeader>
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        {Object.entries(groups).map(([k, v]) => <Stat key={k} label={k} value={v.length} />)}
      </div>
      <form action={createTask} className="card mb-6 flex flex-wrap gap-3 p-4">
        <input name="title" required placeholder="New task" className="input max-w-md" />
        <select name="kind" className="input w-32" aria-label="Kind"><option value="todo">To-do</option><option value="email">Email</option><option value="call">Call</option><option value="meeting">Meeting</option></select>
        <input name="dueAt" type="datetime-local" className="input w-56" aria-label="Due" />
        <SubmitButton>Add task</SubmitButton>
      </form>
      {rows.length === 0 && <div className="card"><Empty>No open tasks. Nice.</Empty></div>}
      {Object.entries(groups).filter(([, v]) => v.length).map(([name, items]) => (
        <section key={name} className="card mb-6 p-5">
          <div className="mb-2 flex justify-between text-sm text-muted"><h2 className="font-medium">{name}</h2><span>{items.length}</span></div>
          <ul className="divide-y divide-border">
            {items.map(({ task: t, dealTitle }) => {
              const Icon = ICON[t.kind] ?? CheckSquare;
              return (
                <li key={t.id} className="flex items-start gap-4 py-4">
                  <TaskCheckbox id={t.id} done={false} label={t.title} />
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-300"><Icon size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t.title}</p>
                    <p className="text-sm text-muted">
                      {t.dueAt ? `${t.dueAt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${t.dueAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (${relTime(t.dueAt)})` : "No date"}
                      {t.dealId && <> · <Link href={`/deals/${t.dealId}`} className="text-rose-300 hover:underline">{dealTitle}</Link></>}
                    </p>
                  </div>
                  <AiButton className="btn shrink-0" label="Do it" prompt={`Do this task for me as far as you can: "${t.title}" (task id ${t.id}${t.dealId ? `, deal id ${t.dealId}` : ""}). If it needs an email, read the deal history and draft it. Only mark the task complete if nothing is left for me to do.`} />
                  <TaskMenu id={t.id} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
