import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/session";
import { listCompanies, listContacts, listDeals, settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { fullName } from "@/lib/format";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { kind } = await params;
  const f = Object.fromEntries(new URL(req.url).searchParams);
  const s = settingsOf(user);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind);

  if (kind === "deals") {
    ws.columns = ["Deal", "Company", "Contact", "Stage", "Priority", "Value", "Currency", "Probability %", "Close date", "Owner", "Next step", "Last activity"].map((h) => ({ header: h, width: 22 }));
    for (const r of await listDeals(user, f)) {
      ws.addRow([r.deal.title, r.companyName, r.contactFirst ? fullName({ firstName: r.contactFirst, lastName: r.contactLast }) : "", stageLabel(s, r.deal.stage), r.deal.priority, r.deal.value ? Number(r.deal.value) : null, r.deal.currency, r.deal.probability, r.deal.closeDate, r.ownerName, r.deal.nextStep, r.deal.lastActivityAt]);
    }
  } else if (kind === "contacts") {
    ws.columns = ["First name", "Last name", "Job title", "Company", "Email", "Phone", "Country", "Open deals", "Last contact"].map((h) => ({ header: h, width: 22 }));
    for (const r of await listContacts(user, f)) {
      ws.addRow([r.contact.firstName, r.contact.lastName, r.contact.jobTitle, r.companyName, r.contact.email, r.contact.phone, r.contact.country, r.openDeals, r.contact.lastContactAt]);
    }
  } else if (kind === "companies") {
    ws.columns = ["Company", "Domain", "Country", "Industry", "Type", "Deals"].map((h) => ({ header: h, width: 26 }));
    for (const r of await listCompanies(user, f.q)) {
      ws.addRow([r.company.name, r.company.domain, r.company.country, r.company.industry, r.company.companyType, r.deals]);
    }
  } else {
    return NextResponse.json({ error: "Unknown export" }, { status: 404 });
  }
  ws.getRow(1).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="tpm-williams-${kind}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
