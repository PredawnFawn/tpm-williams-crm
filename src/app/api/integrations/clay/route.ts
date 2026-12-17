import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { and, asc, eq, ilike } from "drizzle-orm";
import { db, schema } from "@/db";
import { withDefaults } from "@/lib/settings";

/**
 * Clay posts enriched rows back here (an "HTTP API" column in the Clay table, method POST,
 * URL = the callback_url the CRM sent with the row). Rows that carry crm_id update that record;
 * rows without one (for example a Clay search table) are added as new leads.
 * Only empty fields are filled; nothing the team typed is overwritten.
 */

type Row = Record<string, unknown>;
const pick = (r: Row, ...keys: string[]) => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return null;
};

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || req.headers.get("x-crm-token") || "";
  const orgs = await db.select().from(schema.organizations).orderBy(asc(schema.organizations.createdAt));
  const org = orgs.find((o) => {
    const t = withDefaults(o.settings).clayInboundToken;
    return t && token && same(t, token);
  });
  if (!org) return NextResponse.json({ error: "Unknown token" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  }
  const rows = (Array.isArray(body) ? body : [body]).slice(0, 200) as Row[];
  const admin = await db.query.users.findFirst({ where: and(eq(schema.users.orgId, org.id), eq(schema.users.role, "admin")) });
  let updated = 0, created = 0;

  for (const r of rows) {
    const known = new Set(["crm_type", "crm_id", "callback_url", "note"]);
    const extra = Object.entries(r).filter(([k, v]) => !known.has(k) && v !== null && v !== "" && typeof v !== "object").map(([k, v]) => `${k}: ${v}`).join("\n");
    const type = pick(r, "crm_type");
    const id = pick(r, "crm_id");

    if (type === "contact" && id) {
      const c = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, org.id), eq(schema.contacts.id, id)) });
      if (!c) continue;
      await db.update(schema.contacts).set({
        email: c.email ?? pick(r, "work_email", "email")?.toLowerCase() ?? null,
        phone: c.phone ?? pick(r, "mobile_phone", "phone", "phone_number"),
        jobTitle: c.jobTitle ?? pick(r, "job_title", "title"),
        linkedin: c.linkedin ?? pick(r, "linkedin", "linkedin_url"),
        country: c.country ?? pick(r, "country", "location"),
        updatedAt: new Date(),
      }).where(eq(schema.contacts.id, c.id));
      if (extra) await db.insert(schema.activities).values({ orgId: org.id, contactId: c.id, type: "note", subject: "Enriched by Clay", body: extra.slice(0, 8000) });
      updated++;
      continue;
    }

    const name = pick(r, "company", "company_name", "name");
    const domain = pick(r, "domain", "company_domain", "website")?.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? null;
    let company = type === "company" && id
      ? await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, org.id), eq(schema.companies.id, id)) })
      : domain
        ? await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, org.id), eq(schema.companies.domain, domain)) })
        : name
          ? await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, org.id), ilike(schema.companies.name, name)) })
          : undefined;
    if (company) {
      await db.update(schema.companies).set({
        domain: company.domain ?? domain,
        industry: company.industry ?? pick(r, "industry"),
        country: company.country ?? pick(r, "country", "hq_country"),
        linkedin: company.linkedin ?? pick(r, "linkedin", "linkedin_url", "company_linkedin"),
        notes: extra ? [company.notes, `Clay (${new Date().toISOString().slice(0, 10)}):\n${extra}`].filter(Boolean).join("\n\n").slice(0, 20000) : company.notes,
        updatedAt: new Date(),
      }).where(eq(schema.companies.id, company.id));
      updated++;
    } else if (name) {
      [company] = await db.insert(schema.companies).values({
        orgId: org.id, ownerId: admin?.id ?? null, name, domain, industry: pick(r, "industry"), country: pick(r, "country"),
        linkedin: pick(r, "linkedin", "company_linkedin"), notes: `Added by Clay.\n${extra}`.slice(0, 20000),
      }).returning();
      created++;
    }
    // A person on the same row (people search tables).
    const first = pick(r, "first_name");
    if (company && first) {
      const email = pick(r, "work_email", "email")?.toLowerCase() ?? null;
      const exists = email ? await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, org.id), eq(schema.contacts.email, email)) }) : undefined;
      if (!exists) {
        await db.insert(schema.contacts).values({
          orgId: org.id, ownerId: admin?.id ?? null, companyId: company.id, firstName: first, lastName: pick(r, "last_name"), jobTitle: pick(r, "job_title", "title"),
          email, phone: pick(r, "mobile_phone", "phone"), linkedin: pick(r, "person_linkedin", "linkedin_profile"), source: "Clay",
        });
        created++;
      }
    }
  }
  // Clay usually posts one row per call; only batches get a bell notification, so it does not flood.
  if (admin && rows.length > 1 && (created || updated)) {
    await db.insert(schema.notifications).values({ orgId: org.id, userId: admin.id, title: `Clay: ${created} added, ${updated} enriched`, link: "/companies" });
  }
  return NextResponse.json({ ok: true, created, updated });
}
