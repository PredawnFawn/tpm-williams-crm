import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { and, eq, ilike } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/session";

const ALIASES: Record<string, string[]> = {
  firstName: ["first name", "firstname", "given name", "name", "full name"],
  lastName: ["last name", "lastname", "surname", "family name"],
  email: ["email", "e-mail", "email address"],
  jobTitle: ["job title", "title", "position", "role"],
  phone: ["phone", "mobile", "telephone", "phone number"],
  company: ["company", "organisation", "organization", "account"],
  country: ["country"],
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
  const file = (await req.formData()).get("file") as File | null;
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
  if (col.firstName < 0 && col.email < 0) return NextResponse.json({ error: "Need at least a Name or Email column." }, { status: 400 });

  let added = 0, skipped = 0;
  for (const r of rows.slice(1, 5001)) {
    const get = (k: string) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");
    let first = get("firstName"), last = get("lastName");
    const email = get("email").toLowerCase();
    if (!last && first.includes(" ")) [first, last] = [first.split(" ")[0], first.split(" ").slice(1).join(" ")];
    if (!first && !email) { skipped++; continue; }
    if (email && (await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, user.orgId), eq(schema.contacts.email, email)) }))) { skipped++; continue; }
    let companyId: string | null = null;
    const companyName = get("company");
    if (companyName) {
      const co = await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), ilike(schema.companies.name, companyName)) });
      companyId = co?.id ?? (await db.insert(schema.companies).values({ orgId: user.orgId, ownerId: user.id, name: companyName, country: get("country") || null }).returning())[0].id;
    }
    await db.insert(schema.contacts).values({
      orgId: user.orgId, ownerId: user.id, firstName: first || email.split("@")[0], lastName: last || null, email: email || null,
      jobTitle: get("jobTitle") || null, phone: get("phone") || null, country: get("country") || null, companyId,
    });
    added++;
  }
  return NextResponse.json({ added, skipped });
}
