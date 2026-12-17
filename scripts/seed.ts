/**
 * Demo data so the CRM can be clicked through before real data exists.
 * Everything here is fictional. Run: npm run seed   (wipe it again: npm run seed -- --clear)
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { DEFAULT_SETTINGS } from "../src/lib/settings";

const day = 86400000;
const ago = (d: number) => new Date(Date.now() - d * day);
const inDays = (d: number) => new Date(Date.now() + d * day).toISOString().slice(0, 10);

async function main() {
  const email = (process.env.SUPERADMIN_EMAIL || "admin@example.com").toLowerCase();
  let org = await db.query.organizations.findFirst();
  if (!org) [org] = await db.insert(schema.organizations).values({ name: "TPM Williams", settings: DEFAULT_SETTINGS }).returning();
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (!user) [user] = await db.insert(schema.users).values({ orgId: org.id, email, name: "Super admin", role: "admin" }).returning();

  if (process.argv.includes("--clear")) {
    for (const t of [schema.aiChanges, schema.aiRuns, schema.emailDrafts, schema.activities, schema.tasks, schema.subscriptions, schema.forecastSnapshots, schema.notifications, schema.deals, schema.contacts, schema.companies, schema.templates]) {
      await db.delete(t).where(eq(t.orgId, org.id));
    }
    console.log("Demo data cleared.");
    process.exit(0);
  }
  if (await db.query.companies.findFirst({ where: eq(schema.companies.orgId, org.id) })) {
    console.log("Data already exists; not seeding. Use --clear first.");
    process.exit(0);
  }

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

  await db.insert(schema.subscriptions).values([
    { ...base, dealId: deals[6].id, companyId: nr.id, name: "Northline framework · cost consultancy", value: "310000", startDate: inDays(-320), endDate: inDays(45) },
    { ...base, dealId: deals[7].id, companyId: ch.id, name: "Cedar retained advisory", value: "48000", currency: "SAR" as const, startDate: inDays(-75), endDate: inDays(290) },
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
  await db.insert(schema.notifications).values({ orgId: org.id, userId: user.id, title: "Welcome to the TPM Williams CRM", body: "This is demo data. Clear it with: npm run seed -- --clear", link: "/admin" });

  console.log(`Seeded demo data for ${email}.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
