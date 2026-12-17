"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";

const STATUSES = ["idea", "drafting", "ready", "scheduled", "posted", "dropped"] as const;
type Status = (typeof STATUSES)[number];
const CHANNELS = ["linkedin_personal", "linkedin_company", "article", "case_study", "video", "newsletter", "website"] as const;
type Channel = (typeof CHANNELS)[number];

export async function addContent(f: FormData) {
  const u = await requireUser();
  const title = String(f.get("title") || "").trim();
  if (!title) return;
  const companyId = String(f.get("companyId") || "") || null;
  if (companyId && !(await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, companyId)) }))) return;
  const channel = (CHANNELS.includes(String(f.get("channel")) as Channel) ? String(f.get("channel")) : "linkedin_personal") as Channel;
  const [row] = await db.insert(schema.contentItems).values({ orgId: u.orgId, companyId, title, channel, angle: String(f.get("angle") || "").trim() || null }).returning();
  revalidatePath("/content");
  redirect(`/content/${row.id}`);
}

export async function saveContent(id: string, f: FormData) {
  const u = await requireUser();
  const item = await db.query.contentItems.findFirst({ where: and(eq(schema.contentItems.orgId, u.orgId), eq(schema.contentItems.id, id)) });
  if (!item) return;
  const status = (STATUSES.includes(String(f.get("status")) as Status) ? String(f.get("status")) : item.status) as Status;
  const postUrl = String(f.get("postUrl") || "").trim() || null;
  await db.update(schema.contentItems).set({
    title: String(f.get("title") || item.title).trim() || item.title,
    angle: String(f.get("angle") ?? "").trim() || null,
    body: String(f.get("body") ?? "").trim() || null,
    status,
    scheduledFor: String(f.get("scheduledFor") || "") || null,
    postUrl,
    postedAt: status === "posted" ? (item.postedAt ?? new Date()) : null,
    updatedAt: new Date(),
  }).where(eq(schema.contentItems.id, id));
  revalidatePath("/content");
  revalidatePath(`/content/${id}`);
}

export async function deleteContent(id: string) {
  const u = await requireUser();
  await db.delete(schema.contentItems).where(and(eq(schema.contentItems.orgId, u.orgId), eq(schema.contentItems.id, id)));
  revalidatePath("/content");
  redirect("/content");
}
