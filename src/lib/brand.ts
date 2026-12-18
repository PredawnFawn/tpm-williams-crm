import type { OrgSettings } from "@/db/schema";

/**
 * One codebase, one deployment per company. NEXT_PUBLIC_BRAND picks the company at build time
 * (it is inlined into both server and browser code), so each Worker is built with its own value.
 * Everything that differs between companies lives here: name, look, sign-in provider, defaults
 * and which modules are switched on.
 */

export type BrandKey = "tpm" | "aljindi";
export type AuthProvider = "microsoft" | "google";

export type Brand = {
  key: BrandKey;
  name: string;
  appName: string;
  description: string;
  /** Microsoft 365 (Outlook, Teams, OneDrive) or Google Workspace (Gmail, Calendar). */
  auth: AuthProvider;
  /** A logo image pair for light and dark themes, or null to draw the text wordmark. */
  logo: { light: string; dark: string; ratio: number } | null;
  wordmark: { main: string; accent: string };
  /** Brand colours in words, for AI-made visuals. */
  palette: string;
  loginHeadline: [string, string];
  loginBlurb: string;
  emailPlaceholder: string;
  /** Default deal stages for a new organization. */
  stages: OrgSettings["stages"];
  modules: {
    contracts: boolean;
    /** Agency mode: a board per client, content ideas, AI agents. */
    clients: boolean;
    content: boolean;
  };
  /** What a new organization's Company brain starts with, so the AI is useful on day one. */
  starterProfile: Partial<CompanyProfile>;
};

export type CompanyProfile = {
  website: string;
  about: string;
  offer: string;
  idealClients: string;
  tone: string;
  outbound: string;
  proof: string;
  dontSay: string;
  learnedFromEmail?: string;
  updatedAt?: string;
};

export const EMPTY_PROFILE: CompanyProfile = {
  website: "",
  about: "",
  offer: "",
  idealClients: "",
  tone: "",
  outbound: "",
  proof: "",
  dontSay: "",
};

const BRANDS: Record<BrandKey, Brand> = {
  tpm: {
    key: "tpm",
    name: "TPM Williams",
    appName: "TPM Williams CRM",
    description: "AI-native CRM for TPM Williams, connected to Microsoft 365.",
    auth: "microsoft",
    logo: { light: "/logo-light.png", dark: "/logo-dark.png", ratio: 498 / 800 },
    wordmark: { main: "TPM", accent: "Williams" },
    palette: "TPM Williams red #b12732 with black #14141b and white; red is the accent, never the background of large areas.",
    loginHeadline: ["Tell it what happened.", "It moves the deal."],
    loginBlurb: "Your pipeline, run by an AI that does the updates itself. Every change can be undone, and no email goes out without your tap.",
    emailPlaceholder: "name@tpmwilliams.com",
    stages: [
      { key: "enquiry", label: "Enquiry", probability: 5, kind: "open" },
      { key: "qualified", label: "Qualified", probability: 20, kind: "open" },
      { key: "fee_proposal", label: "Fee proposal", probability: 35, kind: "open" },
      { key: "submitted", label: "Submitted", probability: 50, kind: "open" },
      { key: "negotiation", label: "Negotiation", probability: 75, kind: "open" },
      { key: "won", label: "Won", probability: 100, kind: "won" },
      { key: "lost", label: "Lost", probability: 0, kind: "lost" },
    ],
    modules: { contracts: true, clients: false, content: false },
    starterProfile: {
      website: "https://www.tpmwilliams.com",
      about: "TPM Williams is a cost consultancy and project management firm working in the UAE and Saudi Arabia.",
    },
  },
  aljindi: {
    key: "aljindi",
    name: "Al Jindi Advisory",
    appName: "Al Jindi Advisory",
    description: "Al Jindi Advisory's operating platform: clients, pipeline, content and AI agents, connected to Google Workspace.",
    auth: "google",
    logo: null,
    wordmark: { main: "Al Jindi", accent: "Advisory" },
    palette: "Night #0a0c14 or paper #f3f4f7 backgrounds, ink #0a0c14 / white text, grey #868b9c for secondary text, and electric blue #2b4bff as the single accent (a short bar, underline or highlight). Clean, modern, lots of space, font Inter Tight.",
    loginHeadline: ["Win the client.", "Run the work."],
    loginBlurb: "Pipeline, client boards, content and outbound in one place, with AI agents that do the busywork. Nothing is sent or posted without your tap.",
    emailPlaceholder: "name@aljindiadvisory.com",
    stages: [
      { key: "lead", label: "Lead", probability: 5, kind: "open" },
      { key: "contacted", label: "Contacted", probability: 10, kind: "open" },
      { key: "replied", label: "Replied", probability: 20, kind: "open" },
      { key: "meeting", label: "Meeting booked", probability: 35, kind: "open" },
      { key: "concept", label: "Concept / proposal", probability: 55, kind: "open" },
      { key: "negotiation", label: "Negotiation", probability: 75, kind: "open" },
      { key: "won", label: "Won", probability: 100, kind: "won" },
      { key: "lost", label: "Lost", probability: 0, kind: "lost" },
    ],
    modules: { contracts: true, clients: true, content: true },
    starterProfile: {
      website: "https://aljindiadvisory.com",
      about:
        "Al Jindi Advisory FZ-LLC, Dubai. The outsourced marketing department for established B2B companies: one team, one monthly fee, one person to call. Also a sales partner for technology companies entering the Gulf. Founder and Managing Director: Mick Al Jindi, nine years selling enterprise technology.",
      offer:
        "1. Modernisation: one-time fixed fee project (brand refresh, website, LinkedIn, company profile and sales decks).\n2. Marketing Department (recommended): monthly fee for ongoing marketing (website, SEO and AI search, LinkedIn page and posts, articles, case studies, short video) with a monthly plan, report and call.\n3. Marketing Department + Leads: everything above plus lead generation (target account lists, outreach, booked meetings) and a monthly pipeline review.\nThe client gives about half a day at the start and about thirty minutes a month after. Prices are quoted, not published.",
      idealClients:
        "Established B2B companies in the UAE and the Gulf that have outgrown their website, company profile and decks: industrial, engineering, MEP, fabrication, oil and gas services, building materials, construction services. Usually owner-led or run by a managing director, often 20+ years in business with strong credentials (approvals like ADNOC or FM, big-name projects) that their website undersells. Decision makers: owner, managing director, general manager, head of sales or marketing.\nSecond segment: technology companies from abroad entering the Gulf that need a local commercial presence.",
      tone:
        "Direct, plain and confident. Short declarative sentences, no jargon, no hype. Sales-led: \"Marketing opens the door. Sales walks through it.\" British spelling (modernise, organisation).",
      outbound:
        "Cold email from Mick to the owner or MD. Subject: \"An idea for the {Company} website\". Open with one specific, genuine compliment taken from their website (a credential, project or capability), then say a few areas of the website could be modernised and brought in line with where the industry is today. One line on who we are: \"I run Al Jindi Advisory in Dubai. We act as the in-house marketing team for established companies: website, LinkedIn, and how leadership shows up online.\" Offer a free redesign concept of their website and a short online meeting to walk through it. Close with a simple question: \"Would that be of interest?\" Sign off \"Best regards, Mick\". Under 120 words.",
      proof: "Clients include TPM Williams, VeraLeap, Ferrum Trading, HPM Materials and Resimo. Client work is kept private, so no public case studies.",
      dontSay: "No prices in cold email. No buzzwords (synergy, leverage, cutting-edge). Never criticise the prospect's current website harshly.",
    },
  },
};

export const BRAND_KEY: BrandKey = process.env.NEXT_PUBLIC_BRAND === "aljindi" ? "aljindi" : "tpm";
export const brand: Brand = BRANDS[BRAND_KEY];

export const isGoogle = brand.auth === "google";
/** What the mail and calendar provider is called in the interface. */
export const mailName = isGoogle ? "Gmail" : "Outlook";
export const calendarName = isGoogle ? "Google Calendar" : "Outlook calendar";
