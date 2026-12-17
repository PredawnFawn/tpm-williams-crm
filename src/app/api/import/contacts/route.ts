import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { and, eq, ilike } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/session";
import { withDefaults } from "@/lib/settings";

function domainOf(x: string) {
  return x.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim() || null;
}

const ALIASES: Record<string, string[]> = {
  firstName: ["first name", "firstname", "given name", "name", "full name"],
  lastName: ["last name", "lastname", "surname", "family name"],
  email: ["email", "e-mail", "email address"],
  jobTitle: ["job title", "title", "position", "role"],
  phone: ["phone", "mobile", "telephone", "phone number"],
  company: ["company", "company name", "organisation", "organization", "account"],
  country: ["country", "location", "city"],
  website: ["website", "domain", "company website", "url", "web"],
  industry: ["industry", "sector"],
  linkedin: ["linkedin", "linkedin url", "person linkedin", "linkedin profile"],
  companyLinkedin: ["company linkedin", "company linkedin url"],
  notes: ["notes", "note", "comments", "why", "reason"],
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const form = await req.formData();
  const file = form.get("file") as File | null;
  // "Put them on the pipeline": each company also gets a deal at the first stage.
  const asLeads = form.get("asLeads") === "on" || form.get("asLeads") === "true";
  const s = withDefaults(user.org.settings);
  const firstStage = s.stages.find((x) => x.kind === "open") ?? s.stages[0];
  if (!file) return NextResponse.json({ error: "No file" }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: "File is larger than 5 MB." }, { status: 400 });

  let rows: string[][];
  try {
    if (file.name.toLowerCase().endsWith(".csv")) {
      rows = parseCsv(await file.text());
    } else {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      rows = [];
      ws.eachRow((r) => {
        const vals: string[] = [];
        r.eachCell({ includeEmpty: true }, (c, col) => { vals[col - 1] = c.text?.trim() ?? ""; });
        rows.push(vals);
      });
    }
  } catch {
    return NextResponse.json({ error: "Could not read that file. Use .xlsx or .csv." }, { status: 400 });
  }
  if (rows.length < 2) return NextResponse.json({ error: "The file has no data rows." }, { status: 400 });

  const header = rows[0].map((h) => (h ?? "").toLowerCase().trim());
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(ALIASES)) col[field] = header.findIndex((h) => names.includes(h));
  if (col.firstName < 0 && col.email < 0 && col.company < 0) return NextResponse.json({ error: "Need at least a Name, Email or Company column." }, { status: 400 });

  let added = 0, skipped = 0, companiesAdded = 0, leads = 0;
  for (const r of rows.slice(1, 5001)) {
    const get = (k: string) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");
    let first = get("firstName"), last = get("lastName");
    const email = get("email").toLowerCase();
    if (!last && first.includes(" ")) [first, last] = [first.split(" ")[0], first.split(" ").slice(1).join(" ")];
    const companyName = get("company");
    if (!first && !email && !companyName) { skipped++; continue; }
    let companyId: string | null = null;
    if (companyName) {
      const domain = get("website") ? domainOf(get("website")) : null;
      const co = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), domain ? eq(schema.companies.domain, domain) : ilike(schema.companies.name, companyName)) })
        ?? (domain ? await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), ilike(schema.companies.name, companyName)) }) : undefined);
      if (co) companyId = co.id;
      else {
        companyId = (await db.insert(schema.companies).values({
          orgId: user.orgId, ownerId: user.id, name: companyName, domain, country: get("country") || null, industry: get("industry") || null,
          linkedin: get("companyLinkedin") || null, notes: get("notes") || null,
        }).returning())[0].id;
        companiesAdded++;
      }
    }
    let contactId: string | null = null;
    if (first || email) {
      const existing = email ? await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, user.orgId), eq(schema.contacts.email, email)) }) : undefined;
      if (existing) {
        contactId = existing.id;
        skipped++;
      } else {
        contactId = (await db.insert(schema.contacts).values({
          orgId: user.orgId, ownerId: user.id, firstName: first || email.split("@")[0], lastName: last || null, email: email || null,
          jobTitle: get("jobTitle") || null, phone: get("phone") || null, country: get("country") || null, linkedin: get("linkedin") || null, companyId, source: `Import: ${file.name}`,
        }).returning())[0].id;
        added++;
      }
    }
    if (asLeads && companyId) {
      const has = await db.query.deals.findFirst({ where: and(eq(schema.deals.orgId, user.orgId), eq(schema.deals.companyId, companyId)) });
      if (!has) {
        await db.insert(schema.deals).values({ orgId: user.orgId, ownerId: user.id, companyId, contactId, title: companyName, stage: firstStage.key, probability: firstStage.probability, source: `Import: ${file.name}` });
        leads++;
      }
    }
  }
  return NextResponse.json({ added, skipped, companiesAdded, leads });
}
