import type { OrgSettings } from "@/db/schema";
import { isCurrency } from "./format";
import { brand, EMPTY_PROFILE, isGoogle, type CompanyProfile } from "./brand";

export const DEFAULT_SETTINGS: OrgSettings = {
  currency: "AED",
  stages: brand.stages,
  autopilotHour: 7,
  aiModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  integrations: {
    outlookMail: true,
    outlookCalendar: true,
    outlookContacts: true,
    teams: true,
    oneDrive: true,
  },
  staleDays: 30,
};

export function withDefaults(s: Partial<OrgSettings> | null | undefined): OrgSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...(s || {}),
    currency: isCurrency(s?.currency) ? s.currency : DEFAULT_SETTINGS.currency,
    // Teams, OneDrive and Outlook contacts only exist on Microsoft 365 deployments.
    integrations: isGoogle
      ? { ...DEFAULT_SETTINGS.integrations, ...(s?.integrations || {}), teams: false, oneDrive: false, outlookContacts: false }
      : { ...DEFAULT_SETTINGS.integrations, ...(s?.integrations || {}) },
    stages: s?.stages?.length ? s.stages : DEFAULT_SETTINGS.stages,
  };
}

/** The Company brain, falling back to the brand's starter profile for anything not filled in yet. */
export function profileOf(s: Partial<OrgSettings> | null | undefined): CompanyProfile {
  const saved = s?.profile ?? EMPTY_PROFILE;
  const out = { ...EMPTY_PROFILE, ...brand.starterProfile } as CompanyProfile;
  for (const [k, v] of Object.entries(saved)) if (v) (out as Record<string, unknown>)[k] = v;
  return out;
}

export function openStageKeys(s: OrgSettings) {
  return s.stages.filter((x) => x.kind === "open").map((x) => x.key);
}

export function stageLabel(s: OrgSettings, key: string) {
  return s.stages.find((x) => x.key === key)?.label ?? key;
}

export function stageProbability(s: OrgSettings, key: string) {
  return s.stages.find((x) => x.key === key)?.probability ?? 0;
}
