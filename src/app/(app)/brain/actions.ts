"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/session";
import { profileOf, withDefaults } from "@/lib/settings";
import { runAssistant } from "@/lib/ai";
import { sentSamples } from "@/lib/mail";
import { mailName, type CompanyProfile } from "@/lib/brand";

const FIELDS: (keyof CompanyProfile)[] = ["website", "about", "offer", "idealClients", "tone", "outbound", "proof", "dontSay", "learnedFromEmail"];

export async function saveBrain(f: FormData) {
  const admin = await requireAdmin();
  const s = withDefaults(admin.org.settings);
  const profile = { ...profileOf(s) };
  for (const k of FIELDS) {
    const v = f.get(k);
    if (typeof v === "string") (profile as Record<string, string>)[k] = v.trim();
  }
  profile.updatedAt = new Date().toISOString();
  await db.update(schema.organizations).set({ settings: { ...s, profile } }).where(eq(schema.organizations.id, admin.orgId));
  await db.insert(schema.auditLog).values({ orgId: admin.orgId, actorId: admin.id, action: "brain.saved", detail: "Company brain edited by hand" });
  revalidatePath("/brain");
  redirect("/brain?ok=" + encodeURIComponent("Saved. The AI uses this from now on."));
}

/** Read the company's website and fill in the Company brain from it. */
export async function learnFromWebsite(f: FormData) {
  const admin = await requireAdmin();
  const url = String(f.get("website") || profileOf(admin.org.settings).website || "").trim();
  if (!url) redirect("/brain?error=" + encodeURIComponent("Add the website address first."));
  const out = await runAssistant(
    admin,
    `Onboarding: learn about our company from our website ${url}. Read the home page and the main pages it links to (services, about, packages, clients, contact). Then call update_company_brain once with: website, about (who we are, where, who runs it), offer (each service or package and how it is sold), idealClients (who we sell to, by industry, size, region and job title of the buyer), tone (how we write, with two or three example phrases from the site), proof (clients, results, credentials). Keep what is already in the Company brain unless the website clearly says otherwise, and do not invent anything the site does not say. Reply with three lines on what you learned.`,
  );
  revalidatePath("/brain");
  redirect("/brain?ok=" + encodeURIComponent(out.reply.slice(0, 600) || "Done."));
}

/** Study the emails this person sent and write down how they do outbound. */
export async function learnFromEmail() {
  const admin = await requireAdmin();
  let samples;
  try {
    samples = await sentSamples(admin.id, 25);
  } catch (e) {
    redirect("/brain?error=" + encodeURIComponent((e as Error).message));
  }
  if (!samples.length) redirect("/brain?error=" + encodeURIComponent(`No sent emails found in ${mailName}.`));
  const context = samples.map((m, i) => `--- Email ${i + 1} · to ${m.to} · ${m.date.slice(0, 10)}\nSubject: ${m.subject}\n\n${m.body}`).join("\n\n");
  const out = await runAssistant(
    admin,
    `Onboarding: study the ${samples.length} emails I sent most recently (in the context below). Separate cold outbound from replies and client work. Then call update_company_brain once with: outbound (the outbound playbook: who I write to, subject line patterns, how the first line is personalised, the offer and call to action, length, sign-off, follow-up pattern; quote one short example of a strong first line) and tone (how I write: sentence length, formality, spelling, phrases I reuse). Do not copy personal details of recipients into the brain. Reply with three lines on what you learned.`,
    { context, web: false },
  );
  const s = withDefaults(admin.org.settings);
  const fresh = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, admin.orgId) });
  const profile = { ...profileOf(fresh?.settings ?? s), learnedFromEmail: `Studied ${samples.length} sent emails on ${new Date().toISOString().slice(0, 10)}. ${out.reply.slice(0, 1200)}` };
  await db.update(schema.organizations).set({ settings: { ...withDefaults(fresh?.settings ?? s), profile } }).where(eq(schema.organizations.id, admin.orgId));
  revalidatePath("/brain");
  redirect("/brain?ok=" + encodeURIComponent(out.reply.slice(0, 600) || "Done."));
}
