import type { OrgSettings } from "@/db/schema";

export const DEFAULT_SETTINGS: OrgSettings = {
  currency: "USD",
  stages: [
    { key: "enquiry", label: "Enquiry", probability: 5, kind: "open" },
    { key: "qualified", label: "Qualified", probability: 20, kind: "open" },
    { key: "fee_proposal", label: "Fee proposal", probability: 35, kind: "open" },
    { key: "submitted", label: "Submitted", probability: 50, kind: "open" },
    { key: "negotiation", label: "Negotiation", probability: 75, kind: "open" },
    { key: "won", label: "Won", probability: 100, kind: "won" },
    { key: "lost", label: "Lost", probability: 0, kind: "lost" },
  ],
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
    integrations: { ...DEFAULT_SETTINGS.integrations, ...(s?.integrations || {}) },
    stages: s?.stages?.length ? s.stages : DEFAULT_SETTINGS.stages,
  };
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
