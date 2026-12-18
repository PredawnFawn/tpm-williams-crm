import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { and, asc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./session";
import { brand, type CompanyProfile } from "./brand";
import { profileOf, withDefaults } from "./settings";
import { sanitizeSvg } from "./svg";

/**
 * The tools that turn the CRM into a company workspace: research and lead lists, Clay,
 * the Company brain, client boards and marketing content. Used by the assistant chat, the
 * AI agents and the MCP connection. Every change is recorded so it can be undone.
 */

export type Recorder = (
  entity: (typeof schema.aiChanges.$inferInsert)["entity"],
  entityId: string,
  action: "create" | "update",
  before: unknown,
  after: unknown,
  summary: string,
) => Promise<void>;

const str = { type: "string" } as const;
const dateStr = { type: "string", description: "YYYY-MM-DD" } as const;

const COLUMNS = ["backlog", "todo", "doing", "waiting", "done"] as const;
const CHANNELS = ["linkedin_personal", "linkedin_company", "article", "case_study", "video", "newsletter", "website"] as const;
const CONTENT_STATUS = ["idea", "drafting", "ready", "scheduled", "posted", "dropped"] as const;

export function agencyTools(): Anthropic.Tool[] {
  const tools: Anthropic.Tool[] = [
    {
      name: "add_leads",
      description:
        "Add prospects to the CRM in bulk, for example from research or a pasted list. Each lead is a company and (optionally) a person there. Companies are matched by domain or name and people by email, so nothing is duplicated. Set createDeal to also put each lead on the pipeline at the first stage. Returns what was created and what already existed.",
      input_schema: {
        type: "object",
        properties: {
          leads: {
            type: "array",
            items: {
              type: "object",
              properties: {
                company: str, domain: { type: "string", description: "Website domain, e.g. acme.ae" }, industry: str, country: str, linkedin: str,
                companyNotes: { type: "string", description: "Why they fit, signals found, sources" },
                firstName: str, lastName: str, jobTitle: str, email: str, phone: str, personLinkedin: str,
              },
              required: ["company"],
            },
          },
          source: { type: "string", description: "Where these came from, e.g. 'AI research: UAE MEP contractors' or 'Clay'" },
          createDeal: { type: "boolean" },
        },
        required: ["leads"],
      },
    },
    {
      name: "send_to_clay",
      description:
        "Send companies or contacts from the CRM to the connected Clay table for enrichment (emails, phone numbers, headcount, tech stack and whatever the table is set up to find). Clay posts the enriched rows back into the CRM on its own; tell the user results arrive in a few minutes.",
      input_schema: {
        type: "object",
        properties: { companyIds: { type: "array", items: str }, contactIds: { type: "array", items: str }, note: str },
      },
    },
    {
      name: "get_company_brain",
      description: "Read the Company brain: what this company sells, to whom, its tone of voice and its outbound approach. Use before writing outreach or content.",
      input_schema: { type: "object", properties: {} },
    },
    {
      name: "update_company_brain",
      description:
        "Update the Company brain when the user teaches you something about the company (offer, ideal clients, tone, outbound approach, proof points, words to avoid). Only the fields given are changed. Admins only.",
      input_schema: {
        type: "object",
        properties: { website: str, about: str, offer: str, idealClients: str, tone: str, outbound: str, proof: str, dontSay: str },
      },
    },
  ];
  if (brand.modules.clients) {
    tools.push(
      {
        name: "list_clients",
        description: "List the companies that are clients (active, paused or former), with open card counts.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "set_client_status",
        description: "Mark a company as a client (active, paused or former), or clear it with null. Winning a deal usually means it becomes an active client.",
        input_schema: { type: "object", properties: { companyId: str, status: { type: ["string", "null"], enum: ["active", "paused", "former", null] } }, required: ["companyId", "status"] },
      },
      {
        name: "list_board",
        description: "Cards on a client's board (or every client's when companyId is left out), grouped by column: backlog, todo, doing, waiting (on the client), done. Use dueBefore to find what is due.",
        input_schema: { type: "object", properties: { companyId: str, dueBefore: dateStr, includeDone: { type: "boolean" } } },
      },
      {
        name: "create_card",
        description: "Add a card to a client's board: a task, a deliverable, a piece of content or a meeting.",
        input_schema: {
          type: "object",
          properties: {
            companyId: str, title: str, description: str, column: { type: "string", enum: [...COLUMNS] },
            kind: { type: "string", enum: ["task", "deliverable", "content", "meeting"] }, dueDate: dateStr, link: str,
          },
          required: ["companyId", "title"],
        },
      },
      {
        name: "update_card",
        description: "Change a card: move it to another column, rename it, change its due date or description.",
        input_schema: {
          type: "object",
          properties: { id: str, title: str, description: str, column: { type: "string", enum: [...COLUMNS] }, dueDate: dateStr, link: str },
          required: ["id"],
        },
      },
    );
  }
  if (brand.modules.content) {
    tools.push(
      {
        name: "list_content",
        description: "Marketing content ideas and drafts, for our own channels (companyId left out) or one client's.",
        input_schema: { type: "object", properties: { companyId: str, status: { type: "string", enum: [...CONTENT_STATUS] } } },
      },
      {
        name: "create_content",
        description:
          "Save a content idea or draft: a LinkedIn post, article, case study, video script or newsletter. companyId is the client it is for; leave it out for our own channels. Always include a visual for LinkedIn posts: visualSvg is a complete standalone SVG, width 1080 and height 1350 (portrait) or 1080x1080, using only <svg>, <rect>, <circle>, <line>, <path>, <polygon>, <g>, <text>, <tspan>, <defs>, <linearGradient>, <stop>. Use the brand colours (" + brand.palette + "), generous margins, at most ~25 words of large, legible text (headline 64-96px), and a small brand name in a corner. No images, scripts, foreignObject or external fonts (use font-family=\"Inter, Helvetica, Arial, sans-serif\").",
        input_schema: {
          type: "object",
          properties: {
            companyId: str, channel: { type: "string", enum: [...CHANNELS] }, title: str,
            angle: { type: "string", description: "The idea in one or two sentences: hook and why it matters to the reader" },
            body: { type: "string", description: "The full draft, ready to post" },
            visualSvg: str, status: { type: "string", enum: [...CONTENT_STATUS] }, scheduledFor: dateStr,
          },
          required: ["title"],
        },
      },
      {
        name: "update_content",
        description: "Change a content item: rewrite the draft, replace the visual, change status or date.",
        input_schema: {
          type: "object",
          properties: { id: str, title: str, angle: str, body: str, visualSvg: str, status: { type: "string", enum: [...CONTENT_STATUS] }, scheduledFor: dateStr, postUrl: str },
          required: ["id"],
        },
      },
    );
  }
  return tools;
}

export const AGENCY_TOOL_NAMES = new Set(agencyTools().map((t) => t.name));

const PROFILE_KEYS: (keyof CompanyProfile)[] = ["website", "about", "offer", "idealClients", "tone", "outbound", "proof", "dontSay"];

function normDomain(d?: unknown) {
  if (!d) return null;
  return String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim() || null;
}

function pickDefined(obj: Record<string, unknown>, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export async function runAgencyTool(user: CurrentUser, record: Recorder, name: string, input: Record<string, unknown>): Promise<unknown> {
  const u = user;
  const s = withDefaults(u.org.settings);
  switch (name) {
    case "add_leads": {
      const leads = (Array.isArray(input.leads) ? input.leads : []) as Record<string, string | undefined>[];
      const source = input.source ? String(input.source) : "AI";
      const firstStage = s.stages.find((x) => x.kind === "open")?.key ?? s.stages[0].key;
      const created: string[] = [];
      const existing: string[] = [];
      for (const l of leads.slice(0, 200)) {
        if (!l.company?.trim()) continue;
        const domain = normDomain(l.domain);
        let company = await db.query.companies.findFirst({
          where: and(eq(schema.companies.orgId, u.orgId), domain ? or(eq(schema.companies.domain, domain), ilike(schema.companies.name, l.company.trim())) : ilike(schema.companies.name, l.company.trim())),
        });
        if (!company) {
          [company] = await db.insert(schema.companies).values({
            orgId: u.orgId, ownerId: u.id, name: l.company.trim(), domain, industry: l.industry ?? null, country: l.country ?? null,
            linkedin: l.linkedin ?? null, notes: [l.companyNotes, `Source: ${source}`].filter(Boolean).join("\n"),
          }).returning();
          await record("company", company.id, "create", null, company, `Added lead company ${company.name}`);
          created.push(company.name);
        } else existing.push(company.name);

        let contactId: string | null = null;
        if (l.firstName?.trim()) {
          const email = l.email?.trim().toLowerCase() || null;
          let contact = email ? await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, u.orgId), eq(schema.contacts.email, email)) }) : undefined;
          if (!contact) {
            [contact] = await db.insert(schema.contacts).values({
              orgId: u.orgId, ownerId: u.id, companyId: company.id, firstName: l.firstName.trim(), lastName: l.lastName ?? null, jobTitle: l.jobTitle ?? null,
              email, phone: l.phone ?? null, country: l.country ?? null, linkedin: l.personLinkedin ?? null, source,
            }).returning();
            await record("contact", contact.id, "create", null, contact, `Added lead ${contact.firstName} ${contact.lastName ?? ""} at ${company.name}`.trim());
          }
          contactId = contact.id;
        }
        if (input.createDeal) {
          const open = await db.query.deals.findFirst({ where: and(eq(schema.deals.orgId, u.orgId), eq(schema.deals.companyId, company.id)) });
          if (!open) {
            const [deal] = await db.insert(schema.deals).values({
              orgId: u.orgId, ownerId: u.id, companyId: company.id, contactId, title: company.name, stage: firstStage, source,
              probability: s.stages.find((x) => x.key === firstStage)?.probability ?? 5,
            }).returning();
            await record("deal", deal.id, "create", null, deal, `Put ${company.name} on the pipeline`);
          }
        }
      }
      return { created: created.length, alreadyInCrm: existing.length, createdCompanies: created, existingCompanies: existing };
    }

    case "send_to_clay": {
      if (!s.clayWebhookUrl) return { error: "Clay is not connected. An admin can paste the Clay table's webhook URL in Admin → Integrations." };
      const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
      const callback = s.clayInboundToken ? `${appUrl}/api/integrations/clay?token=${s.clayInboundToken}` : null;
      const companyIds = (input.companyIds as string[] | undefined) ?? [];
      const contactIds = (input.contactIds as string[] | undefined) ?? [];
      const rows: Record<string, unknown>[] = [];
      for (const id of companyIds.slice(0, 100)) {
        const c = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, id)) });
        if (c) rows.push({ crm_type: "company", crm_id: c.id, company: c.name, domain: c.domain, country: c.country, industry: c.industry, linkedin: c.linkedin, callback_url: callback, note: input.note ?? null });
      }
      for (const id of contactIds.slice(0, 100)) {
        const p = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, u.orgId), eq(schema.contacts.id, id)) });
        if (!p) continue;
        const c = p.companyId ? await db.query.companies.findFirst({ where: eq(schema.companies.id, p.companyId) }) : null;
        rows.push({ crm_type: "contact", crm_id: p.id, first_name: p.firstName, last_name: p.lastName, job_title: p.jobTitle, email: p.email, linkedin: p.linkedin, company: c?.name, domain: c?.domain, callback_url: callback, note: input.note ?? null });
      }
      let sent = 0;
      for (const row of rows) {
        const res = await fetch(s.clayWebhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row) });
        if (res.ok) sent++;
      }
      return { sentToClay: sent, of: rows.length, note: callback ? "Clay will post enriched rows back into the CRM." : "Clay has no way to post results back yet: an admin should create the Clay return link in Admin." };
    }

    case "get_company_brain":
      return profileOf(u.org.settings);

    case "update_company_brain": {
      if (u.role !== "admin") return { error: "Only an admin can change the Company brain." };
      const before = profileOf(u.org.settings);
      const patch = pickDefined(input, PROFILE_KEYS as string[]) as Partial<CompanyProfile>;
      const profile = { ...before, ...patch, updatedAt: new Date().toISOString() };
      await db.update(schema.organizations).set({ settings: { ...s, profile } }).where(eq(schema.organizations.id, u.orgId));
      u.org.settings = { ...s, profile };
      await db.insert(schema.auditLog).values({ orgId: u.orgId, actorId: u.id, action: "brain.updated", detail: `AI updated: ${Object.keys(patch).join(", ")}` });
      return { ok: true, updated: Object.keys(patch) };
    }

    case "list_clients": {
      const rows = await db
        .select({
          id: schema.companies.id, name: schema.companies.name, status: schema.companies.clientStatus, domain: schema.companies.domain,
          openCards: sql<number>`(select count(*)::int from client_cards c where c.company_id = "companies"."id" and c.column <> 'done')`,
        })
        .from(schema.companies)
        .where(and(eq(schema.companies.orgId, u.orgId), sql`${schema.companies.clientStatus} is not null`))
        .orderBy(asc(schema.companies.name));
      return rows;
    }

    case "set_client_status": {
      const before = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, String(input.companyId))) });
      if (!before) return { error: "Company not found" };
      const status = (input.status as "active" | "paused" | "former" | null) ?? null;
      await db.update(schema.companies).set({ clientStatus: status, updatedAt: new Date() }).where(eq(schema.companies.id, before.id));
      await record("company", before.id, "update", { clientStatus: before.clientStatus }, { clientStatus: status }, status ? `${before.name} is now a ${status} client` : `${before.name} is no longer a client`);
      return { ok: true };
    }

    case "list_board": {
      const c = schema.clientCards;
      const rows = await db
        .select({ id: c.id, companyId: c.companyId, client: schema.companies.name, title: c.title, description: c.description, column: c.column, kind: c.kind, dueDate: c.dueDate, link: c.link })
        .from(c)
        .innerJoin(schema.companies, eq(c.companyId, schema.companies.id))
        .where(and(
          eq(c.orgId, u.orgId),
          input.companyId ? eq(c.companyId, String(input.companyId)) : undefined,
          input.includeDone ? undefined : ne(c.column, "done"),
          input.dueBefore ? sql`${c.dueDate} <= ${String(input.dueBefore)}` : undefined,
        ))
        .orderBy(asc(c.dueDate), asc(c.position))
        .limit(200);
      return rows;
    }

    case "create_card": {
      const company = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, String(input.companyId))) });
      if (!company) return { error: "Client not found. Use list_clients or search_crm for the company id." };
      const [row] = await db.insert(schema.clientCards).values({
        orgId: u.orgId, companyId: company.id, assigneeId: u.id, title: String(input.title), description: (input.description as string) ?? null,
        column: (input.column as "todo") ?? "todo", kind: (input.kind as "task") ?? "task", dueDate: (input.dueDate as string) ?? null,
        link: (input.link as string) ?? null, createdBy: "ai",
      }).returning();
      if (!company.clientStatus) await db.update(schema.companies).set({ clientStatus: "active" }).where(eq(schema.companies.id, company.id));
      await record("client_card", row.id, "create", null, row, `Added "${row.title}" to ${company.name}'s board`);
      return row;
    }

    case "update_card": {
      const before = await db.query.clientCards.findFirst({ where: and(eq(schema.clientCards.orgId, u.orgId), eq(schema.clientCards.id, String(input.id))) });
      if (!before) return { error: "Card not found" };
      const patch = pickDefined(input, ["title", "description", "column", "dueDate", "link"]);
      const extra: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.column === "done" && before.column !== "done") extra.doneAt = new Date();
      const [row] = await db.update(schema.clientCards).set({ ...patch, ...extra }).where(eq(schema.clientCards.id, before.id)).returning();
      await record("client_card", row.id, "update", pickDefined(before as unknown as Record<string, unknown>, [...Object.keys(patch), "doneAt"]), patch, `Updated card "${row.title}": ${Object.keys(patch).join(", ")}`);
      return row;
    }

    case "list_content": {
      const c = schema.contentItems;
      return db
        .select({ id: c.id, companyId: c.companyId, channel: c.channel, title: c.title, angle: c.angle, status: c.status, scheduledFor: c.scheduledFor, hasVisual: sql<boolean>`${c.visualSvg} is not null` })
        .from(c)
        .where(and(eq(c.orgId, u.orgId), input.companyId ? eq(c.companyId, String(input.companyId)) : isNull(c.companyId), input.status ? eq(c.status, input.status as "idea") : undefined))
        .orderBy(sql`${c.createdAt} desc`)
        .limit(50);
    }

    case "create_content": {
      const companyId = input.companyId ? String(input.companyId) : null;
      if (companyId && !(await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, u.orgId), eq(schema.companies.id, companyId)) }))) return { error: "Client not found" };
      const [row] = await db.insert(schema.contentItems).values({
        orgId: u.orgId, companyId, channel: (input.channel as "linkedin_personal") ?? "linkedin_personal", title: String(input.title),
        angle: (input.angle as string) ?? null, body: (input.body as string) ?? null, visualSvg: input.visualSvg ? sanitizeSvg(String(input.visualSvg)) : null,
        status: (input.status as "idea") ?? (input.body ? "ready" : "idea"), scheduledFor: (input.scheduledFor as string) ?? null, createdBy: "ai",
      }).returning();
      await record("content_item", row.id, "create", null, { ...row, visualSvg: row.visualSvg ? "(visual)" : null }, `Content ${row.status === "idea" ? "idea" : "draft"}: ${row.title}`);
      return { id: row.id, status: row.status, hasVisual: Boolean(row.visualSvg), link: "/content" };
    }

    case "update_content": {
      const before = await db.query.contentItems.findFirst({ where: and(eq(schema.contentItems.orgId, u.orgId), eq(schema.contentItems.id, String(input.id))) });
      if (!before) return { error: "Content not found" };
      const patch = pickDefined(input, ["title", "angle", "body", "visualSvg", "status", "scheduledFor", "postUrl"]);
      if (patch.visualSvg) patch.visualSvg = sanitizeSvg(String(patch.visualSvg));
      if (patch.status === "posted" && !before.postedAt) patch.postedAt = new Date();
      const [row] = await db.update(schema.contentItems).set({ ...patch, updatedAt: new Date() }).where(eq(schema.contentItems.id, before.id)).returning();
      await record("content_item", row.id, "update", pickDefined(before as unknown as Record<string, unknown>, Object.keys(patch)), { ...patch, visualSvg: patch.visualSvg ? "(visual)" : undefined }, `Updated content "${row.title}": ${Object.keys(patch).join(", ")}`);
      return { id: row.id, status: row.status };
    }

    default:
      return { error: `Unknown tool ${name}` };
  }
}

/** The Company brain as a block of the system prompt. Empty fields are left out. */
export function brainPrompt(user: CurrentUser) {
  const p = profileOf(user.org.settings);
  const parts: [string, string][] = [
    ["Website", p.website], ["About us", p.about], ["What we sell", p.offer], ["Ideal clients", p.idealClients],
    ["Tone of voice", p.tone], ["How we do outbound", p.outbound], ["Proof points", p.proof], ["Never say", p.dontSay],
    ["Learned from our sent email", p.learnedFromEmail ?? ""],
  ];
  const body = parts.filter(([, v]) => v?.trim()).map(([k, v]) => `## ${k}\n${v.trim()}`).join("\n\n");
  return body ? `<company_brain company="${user.org.name}">\n${body}\n</company_brain>` : "";
}
