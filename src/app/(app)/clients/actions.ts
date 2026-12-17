"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ilike, max } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";

type Column = "backlog" | "todo" | "doing" | "waiting" | "done";
const COLUMNS: Column[] = ["backlog", "todo", "doing", "waiting", "done"];

async function ownCompany(orgId: string, id: string) {
  return db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, orgId), eq(schema.companies.id, id)) });
}

/** Make an existing company a client, or create a new one by name. */
export async function addClient(f: FormData) {
  const u = await requireUser();
  const existingId = String(f.get("companyId") || "");
  const name = String(f.get("name") || "").trim();
  let id = existingId;
  if (!id && name) {
    const found = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), ilike(schema.companies.name, name)) });
    if (found) id = found.id;
    else {
      const domain = String(f.get("domain") || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
      [{ id }] = await db.insert(schema.companies).values({ orgId: u.orgId, ownerId: u.id, name, domain }).returning({ id: schema.companies.id });
    }
  }
  if (!id) return;
  await db.update(schema.companies).set({ clientStatus: "active", updatedAt: new Date() }).where(and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, id)));
  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}

export async function setClientStatus(companyId: string, f: FormData) {
  const u = await requireUser();
  const v = String(f.get("status") || "");
  const status = v === "active" || v === "paused" || v === "former" ? v : null;
  await db.update(schema.companies).set({ clientStatus: status, updatedAt: new Date() }).where(and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, companyId)));
  revalidatePath("/clients");
  revalidatePath(`/clients/${companyId}`);
}

export async function addCard(companyId: string, f: FormData) {
  const u = await requireUser();
  if (!(await ownCompany(u.orgId, companyId))) return;
  const title = String(f.get("title") || "").trim();
  if (!title) return;
  const column = (COLUMNS.includes(String(f.get("column")) as Column) ? String(f.get("column")) : "todo") as Column;
  const [{ top }] = await db.select({ top: max(schema.clientCards.position) }).from(schema.clientCards).where(and(eq(schema.clientCards.companyId, companyId), eq(schema.clientCards.column, column)));
  await db.insert(schema.clientCards).values({
    orgId: u.orgId, companyId, assigneeId: u.id, title, column,
    kind: (["task", "deliverable", "content", "meeting"].includes(String(f.get("kind"))) ? String(f.get("kind")) : "task") as "task",
    dueDate: String(f.get("dueDate") || "") || null, description: String(f.get("description") || "").trim() || null, position: (top ?? 0) + 1,
  });
  revalidatePath(`/clients/${companyId}`);
}

export async function moveCard(id: string, column: Column) {
  const u = await requireUser();
  if (!COLUMNS.includes(column)) return;
  const card = await db.query.clientCards.findFirst({ where: and(eq(schema.clientCards.orgId, u.orgId), eq(schema.clientCards.id, id)) });
  if (!card || card.column === column) return;
  const [{ top }] = await db.select({ top: max(schema.clientCards.position) }).from(schema.clientCards).where(and(eq(schema.clientCards.companyId, card.companyId), eq(schema.clientCards.column, column)));
  await db.update(schema.clientCards).set({ column, position: (top ?? 0) + 1, doneAt: column === "done" ? new Date() : null, updatedAt: new Date() }).where(eq(schema.clientCards.id, id));
  revalidatePath(`/clients/${card.companyId}`);
  revalidatePath("/clients");
}

export async function updateCard(id: string, f: FormData) {
  const u = await requireUser();
  const card = await db.query.clientCards.findFirst({ where: and(eq(schema.clientCards.orgId, u.orgId), eq(schema.clientCards.id, id)) });
  if (!card) return;
  await db.update(schema.clientCards).set({
    title: String(f.get("title") || card.title).trim() || card.title,
    description: String(f.get("description") ?? "").trim() || null,
    dueDate: String(f.get("dueDate") || "") || null,
    link: String(f.get("link") || "").trim() || null,
    updatedAt: new Date(),
  }).where(eq(schema.clientCards.id, id));
  revalidatePath(`/clients/${card.companyId}`);
}

export async function deleteCard(id: string) {
  const u = await requireUser();
  const card = await db.query.clientCards.findFirst({ where: and(eq(schema.clientCards.orgId, u.orgId), eq(schema.clientCards.id, id)) });
  if (!card) return;
  await db.delete(schema.clientCards).where(eq(schema.clientCards.id, id));
  revalidatePath(`/clients/${card.companyId}`);
}
