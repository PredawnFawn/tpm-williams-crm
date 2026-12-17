/**
 * Fictional demo data so the CRM can be clicked through before real data exists.
 * Used by `npm run seed` and by the one-time setup endpoint of a test environment.
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { brand } from "@/lib/brand";
import { DEFAULT_SETTINGS } from "./settings";

const day = 86400000;
const ago = (d: number) => new Date(Date.now() - d * day);
const inDays = (d: number) => new Date(Date.now() + d * day).toISOString().slice(0, 10);

export async function seedDemo(adminEmail: string, opts: { clear?: boolean } = {}): Promise<string> {
  const email = adminEmail.toLowerCase();
  let org = await db.query.organizations.findFirst();
  if (!org) [org] = await db.insert(schema.organizations).values({ name: brand.name, settings: DEFAULT_SETTINGS }).returning();
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (!user) [user] = await db.insert(schema.users).values({ orgId: org.id, email, name: "Super admin", role: "admin" }).returning();

  if (opts.clear) {
    for (const t of [schema.clientCards, schema.contentItems, schema.aiChanges, schema.aiRuns, schema.emailDrafts, schema.activities, schema.tasks, schema.payments, schema.contracts, schema.forecastSnapshots, schema.notifications, schema.deals, schema.contacts, schema.companies, schema.templates]) {
      await db.delete(t).where(eq(t.orgId, org.id));
    }
    return "Demo data cleared.";
  }
  if (await db.query.companies.findFirst({ where: eq(schema.companies.orgId, org.id) })) {
    return "Data already exists; not seeding.";
  }
  if (brand.modules.clients) return seedAgency(org.id, user.id, email);

  const base = { orgId: org.id, ownerId: user.id };
  const cos = await db.insert(schema.companies).values([
    { ...base, name: "Harbour Gate Developments", domain: "harbourgate.example", country: "United Arab Emirates", industry: "Real estate development", companyType: "Developer" },
    { ...base, name: "Northline Rail Authority", domain: "northline.example", country: "United Arab Emirates", industry: "Transport and infrastructure", companyType: "Government" },
    { ...base, name: "Cedar Hospitality Group", domain: "cedarhg.example", country: "Saudi Arabia", industry: "Hospitality", companyType: "Operator" },
    { ...base, name: "Atlas Build Contracting", domain: "atlasbuild.example", country: "Qatar", industry: "Construction", companyType: "Contractor" },
    { ...base, name: "Meridian Health Estates", domain: "meridianhe.example", country: "United Arab Emirates", industry: null, companyType: "Developer" },
  ]).returning();
  const [hg, nr, ch, ab, mh] = cos;

  const people = await db.insert(schema.contacts).values([
    { ...base, companyId: hg.id, firstName: "Layla", lastName: "Haddad", jobTitle: "Development Director", email: "layla.haddad@harbourgate.example", phone: "+971 50 000 0101", country: "United Arab Emirates", lastContactAt: ago(3) },
    { ...base, companyId: nr.id, firstName: "Omar", lastName: "Rahman", jobTitle: "Head of Procurement", email: "omar.rahman@northline.example", country: "United Arab Emirates", lastContactAt: ago(41) },
    { ...base, companyId: ch.id, firstName: "Sofia", lastName: "Marin", jobTitle: "Projects Lead", email: "sofia.marin@cedarhg.example", country: "Saudi Arabia", lastContactAt: ago(9) },
    { ...base, companyId: ab.id, firstName: "Daniel", lastName: "Osei", jobTitle: "Commercial Manager", email: "daniel.osei@atlasbuild.example", country: "Qatar", lastContactAt: ago(58) },
    { ...base, companyId: mh.id, firstName: "Priya", lastName: "Nair", jobTitle: "Estates Manager", email: null, country: "United Arab Emirates" },
    { ...base, companyId: hg.id, firstName: "Tom", lastName: "Keller", jobTitle: "Finance Manager", email: "tom.keller@harbourgate.example", country: "United Arab Emirates", lastContactAt: ago(15) },
  ]).returning();
  const [layla, omar, sofia, daniel, priya] = people;

  const d = (o: Partial<typeof schema.deals.$inferInsert> & { title: string; stage: string }) => ({ ...base, priority: "P2" as const, ...o });
  const deals = await db.insert(schema.deals).values([
    d({ title: "Harbour Gate Tower B · cost management", stage: "negotiation", companyId: hg.id, contactId: layla.id, value: "420000", probability: 75, priority: "P1", closeDate: inDays(18), source: "Referral", region: "Dubai", leadQuality: "strong", nextStep: "Send revised fee letter with the staged payment option.", nextStepDate: inDays(2), lastActivityAt: ago(3), firstResponseAt: ago(60), createdAt: ago(62) }),
    d({ title: "Northline depot extension · QS services", stage: "submitted", companyId: nr.id, contactId: omar.id, value: "265000", probability: 50, closeDate: inDays(45), source: "Tender portal", region: "Abu Dhabi", inProcurement: true, leadQuality: "medium", nextStep: "Ask Omar whether the technical evaluation is finished.", lastActivityAt: ago(41), firstResponseAt: ago(88), createdAt: ago(90) }),
    d({ title: "Cedar resort refurbishment · project management", stage: "fee_proposal", companyId: ch.id, contactId: sofia.id, value: "180000", probability: 35, closeDate: inDays(70), source: "Website", region: "Riyadh", currency: "SAR", leadQuality: "medium", nextStep: "Issue fee proposal after the site visit.", nextStepDate: inDays(5), lastActivityAt: ago(9), firstResponseAt: ago(20), createdAt: ago(21) }),
    d({ title: "Atlas Build · claims support", stage: "qualified", companyId: ab.id, contactId: daniel.id, value: null, probability: 20, priority: "P3", source: "Partner", viaPartner: true, partnerName: "Kestrel Legal", region: "Doha", leadQuality: "weak", nextStep: "Check with Daniel whether the dispute is going ahead.", lastActivityAt: ago(58), createdAt: ago(75) }),
    d({ title: "Meridian clinic fit-out · cost plan", stage: "enquiry", companyId: mh.id, contactId: priya.id, value: null, probability: 5, priority: "P3", source: "Website", region: "Dubai", lastActivityAt: ago(2), createdAt: ago(2) }),
    d({ title: "Harbour Gate masterplan · feasibility study", stage: "qualified", companyId: hg.id, contactId: null, value: "95000", probability: 20, closeDate: null, source: "Referral", region: "Dubai", lastActivityAt: ago(33), firstResponseAt: ago(39), createdAt: ago(40) }),
    d({ title: "Northline station upgrade · cost consultancy", stage: "won", companyId: nr.id, contactId: omar.id, value: "310000", probability: 100, source: "Tender portal", region: "Abu Dhabi", closedAt: ago(12), lastActivityAt: ago(12), firstResponseAt: ago(118), createdAt: ago(120) }),
    d({ title: "Cedar city hotel · due diligence", stage: "won", companyId: ch.id, contactId: sofia.id, value: "48000", probability: 100, source: "Referral", region: "Riyadh", currency: "SAR", closedAt: ago(75), lastActivityAt: ago(75), firstResponseAt: ago(99), createdAt: ago(100) }),
    d({ title: "Atlas Build · tender estimating", stage: "lost", companyId: ab.id, contactId: daniel.id, value: "70000", probability: 0, source: "Partner", viaPartner: true, partnerName: "Kestrel Legal", region: "Doha", lostReason: "Price", closedAt: ago(30), lastActivityAt: ago(30), firstResponseAt: ago(82), createdAt: ago(85) }),
    d({ title: "Riverside mall · value engineering", stage: "lost", companyId: null, contactId: null, value: "120000", probability: 0, source: "Website", region: "Dubai", lostReason: "Went with incumbent", closedAt: ago(50), lastActivityAt: ago(50), createdAt: ago(95) }),
  ]).returning();

  const act = (dealIdx: number, type: "note" | "call" | "meeting" | "email", days: number, body: string, subject?: string) => ({ orgId: org!.id, userId: user!.id, dealId: deals[dealIdx].id, contactId: deals[dealIdx].contactId, type, body, subject: subject ?? null, occurredAt: ago(days) });
  await db.insert(schema.activities).values([
    act(0, "meeting", 10, "Reviewed scope for Tower B. Client wants monthly cost reports and attendance at design team meetings. Asked for a staged payment option.", "Scope review"),
    act(0, "email", 3, "Layla confirmed the board meets on the 5th and wants the revised fee letter before then.", "Re: Tower B fee"),
    act(1, "email", 41, "Submitted the tender documents through the portal. Omar acknowledged receipt.", "Tender submission"),
    act(2, "call", 9, "Intro call with Sofia. 180-key resort, refurbishment in two phases. Site visit agreed.", "Intro call"),
    act(3, "note", 58, "Kestrel Legal introduced us. Dispute may settle, in which case no claims support is needed."),
    act(5, "note", 33, "Early conversation about a feasibility study for the wider masterplan."),
  ]);

  const at = (days: number, hour = 9) => { const x = new Date(Date.now() + days * day); x.setHours(hour, 0, 0, 0); return x; };
  await db.insert(schema.tasks).values([
    { ...base, dealId: deals[0].id, title: "Send revised fee letter: Tower B", kind: "email", dueAt: at(1) },
    { ...base, dealId: deals[1].id, title: "Chase tender evaluation: Northline depot", kind: "email", dueAt: at(-2) },
    { ...base, dealId: deals[2].id, title: "Book Cedar resort site visit", kind: "call", dueAt: at(3, 11) },
    { ...base, dealId: deals[4].id, title: "Reply to Meridian enquiry", kind: "email", dueAt: at(0, 16) },
    { ...base, title: "Update capability statement", kind: "todo", dueAt: null },
  ]);

  // Two live contracts from the won deals: one paying on time, one with a late instalment.
  const [northline, cedar] = await db.insert(schema.contracts).values([
    { ...base, dealId: deals[6].id, companyId: nr.id, contactId: omar.id, name: "Northline station upgrade · cost consultancy", reference: "NRA-PO-2291", value: "310000", startDate: inDays(-50), endDate: inDays(200) },
    { ...base, dealId: deals[7].id, companyId: ch.id, contactId: sofia.id, name: "Cedar city hotel · due diligence", reference: "CHG-0417", value: "48000", currency: "SAR" as const, startDate: inDays(-75), endDate: inDays(15) },
  ]).returning();
  await db.insert(schema.payments).values([
    { orgId: org.id, contractId: northline.id, label: "Payment 1 of 3 (30%) · appointment", amount: "93000", dueDate: inDays(-20), status: "paid" as const, invoiceNumber: "INV-1041", invoicedAt: ago(48), paidAt: ago(17) },
    { orgId: org.id, contractId: northline.id, label: "Payment 2 of 3 (40%) · cost plan issued", amount: "124000", dueDate: inDays(12), status: "invoiced" as const, invoiceNumber: "INV-1058", invoicedAt: ago(18) },
    { orgId: org.id, contractId: northline.id, label: "Payment 3 of 3 (30%) · final report", amount: "93000", dueDate: inDays(75) },
    { orgId: org.id, contractId: cedar.id, label: "Payment 1 of 2 (50%) · appointment", amount: "24000", dueDate: inDays(-45), status: "paid" as const, invoiceNumber: "INV-1029", invoicedAt: ago(73), paidAt: ago(40) },
    { orgId: org.id, contractId: cedar.id, label: "Payment 2 of 2 (50%) · report issued", amount: "24000", dueDate: inDays(-16), status: "invoiced" as const, invoiceNumber: "INV-1052", invoicedAt: ago(46), reminderCount: 1, lastReminderAt: ago(9) },
  ]);

  await db.insert(schema.templates).values([
    { ...base, scope: "team", category: "First reply to an enquiry", name: "First reply to an enquiry", subject: "Your enquiry about {{project}}", body: "Hi {{first_name}},\n\nThank you for getting in touch about {{project}}. We would be glad to help.\n\nSo that we can size our fee properly, could you tell me the approximate construction value, the stage the design has reached, and when you need us to start?\n\nI can talk it through on a short call this week if that is easier.\n\nKind regards,\n{{my_name}}\nTPM Williams" },
    { ...base, scope: "team", category: "Fee proposal sent", name: "Fee proposal sent", subject: "Fee proposal: {{project}}", body: "Hi {{first_name}},\n\nPlease find our fee proposal for {{project}} at the link below. It sets out scope, team, programme and fee.\n\nI will call you on {{follow_up_day}} to go through any questions.\n\nKind regards,\n{{my_name}}" },
    { ...base, scope: "team", category: "Gone quiet", name: "Friendly check-in", subject: "{{project}}: still on your list?", body: "Hi {{first_name}},\n\nI wanted to check whether {{project}} is still moving ahead, and whether anything has changed since we last spoke.\n\nIf timing has shifted, that is no problem. Just let me know when would be a better moment to pick it up.\n\nKind regards,\n{{my_name}}" },
  ]);

  // Two earlier weekly snapshots so the forecast trend has something to show.
  await db.insert(schema.forecastSnapshots).values([
    { orgId: org.id, weekStart: inDays(-21), openValue: "780000", weighted: "352000", openDeals: 5, byStage: {} },
    { orgId: org.id, weekStart: inDays(-14), openValue: "865000", weighted: "471000", openDeals: 5, byStage: {} },
  ]);
  await db.insert(schema.notifications).values({ orgId: org.id, userId: user.id, title: `Welcome to ${brand.appName}`, body: "This is demo data. Clear it with: npm run seed -- --clear", link: "/admin" });

  return `Seeded demo data for ${email}.`;
}

/**
 * Agency mode starts from real data rather than a demo: the current clients (from the website's
 * client list) with empty boards, and the outbound email as a template. Leads come from the
 * person's own list, Gmail and AI research.
 */
async function seedAgency(orgId: string, userId: string, email: string) {
  const clients = [
    { name: "TPM Williams", domain: "tpmwilliams.com", industry: "Cost consultancy and project management" },
    { name: "VeraLeap", domain: null, industry: null },
    { name: "Ferrum Trading", domain: null, industry: null },
    { name: "HPM Materials", domain: null, industry: null },
    { name: "Resimo", domain: null, industry: null },
  ];
  const rows = await db.insert(schema.companies).values(clients.map((c) => ({ orgId, ownerId: userId, ...c, clientStatus: "active" as const, notes: "Client (from the website's client list). Add the website so emails show on the board." }))).returning();
  await db.insert(schema.clientCards).values(rows.map((c) => ({ orgId, companyId: c.id, assigneeId: userId, title: "Fill this board: add what's in progress, waiting and due", column: "todo" as const, kind: "task" as const })));
  await db.insert(schema.templates).values({
    orgId, ownerId: userId, scope: "team", category: "Cold outbound", name: "An idea for your website",
    subject: "An idea for the {{company}} website",
    body: "Hi {{first_name}},\n\nI had a look through your website. {{specific_compliment}}, and there are a few areas where the website could be modernised and brought in line with where the industry is today.\n\nI run Al Jindi Advisory in Dubai. We act as the in-house marketing team for established companies: website, LinkedIn, and how leadership shows up online.\n\nIf it is useful, I would be happy to put together a redesign concept for your website, free of charge, and walk you through it in a short online meeting. Would that be of interest?\n\nBest regards,\n{{my_name}}",
  });
  await db.insert(schema.notifications).values({ orgId, userId, title: `Welcome to ${brand.appName}`, body: "Your five clients are set up with empty boards. Next: teach the Company brain, import your leads, and connect Gmail by signing in with Google.", link: "/brain" });
  return `Set up ${rows.length} clients for ${email}.`;
}
