import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { relTime } from "@/lib/format";
import { PageHeader, Empty } from "@/components/ui";
import { markAllRead } from "../actions";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const rows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user.id)).orderBy(desc(schema.notifications.createdAt)).limit(100);
  return (
    <div className="max-w-3xl">
      <PageHeader title="Notifications" subtitle="What your AI did overnight, payments due and overdue and the weekly data-health check.">
        {rows.some((r) => !r.readAt) && <form action={markAllRead}><button className="btn">Mark all read</button></form>}
      </PageHeader>
      <div className="card">
        {rows.length === 0 ? <Empty>Nothing yet. The autopilot posts here each morning.</Empty> : (
          <ul className="divide-y divide-border">
            {rows.map((n) => (
              <li key={n.id} className="flex gap-3 p-4">
                <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-rose-400"}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{n.link ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}</p>
                  {n.body && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{n.body}</p>}
                </div>
                <span className="shrink-0 text-sm text-muted">{relTime(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
