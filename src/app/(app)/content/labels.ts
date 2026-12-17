import type { ContentItem } from "@/db/schema";

export const CHANNEL_LABEL: Record<ContentItem["channel"], string> = {
  linkedin_personal: "LinkedIn (personal)",
  linkedin_company: "LinkedIn (company page)",
  article: "Article",
  case_study: "Case study",
  video: "Video script",
  newsletter: "Newsletter",
  website: "Website",
};

export const STATUS_TONE: Record<ContentItem["status"], "muted" | "warn" | "bad" | "good"> = {
  idea: "muted",
  drafting: "warn",
  ready: "good",
  scheduled: "good",
  posted: "muted",
  dropped: "bad",
};
