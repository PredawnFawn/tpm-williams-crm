import { Suspense } from "react";
import { and, count, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { Sidebar } from "@/components/sidebar";
import { AiBar } from "@/components/ai";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-muted">Loading…</div>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="min-h-screen">
      <Sidebar isAdmin={user.role === "admin"} unread={n} initials={initials} />
      <main className="ml-[84px] px-3 pb-40 pt-6 sm:px-6 sm:pt-8 lg:px-12">{children}</main>
      <AiBar apiOn={Boolean(process.env.ANTHROPIC_API_KEY)} />
    </div>
  );
}
