import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  numeric,
  jsonb,
  uuid,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export type OrgSettings = {
  currency: "AED" | "SAR";
  stages: { key: string; label: string; probability: number; kind: "open" | "won" | "lost" }[];
  autopilotHour: number;
  aiModel: string;
  integrations: {
    outlookMail: boolean;
    outlookCalendar: boolean;
    outlookContacts: boolean;
    teams: boolean;
    oneDrive: boolean;
  };
  teamsWebhookUrl?: string;
  staleDays: number;
  /** The Company brain: what the AI knows about this company (offer, ideal clients, tone, outbound). */
  profile?: import("@/lib/brand").CompanyProfile;
  /** Clay: rows are pushed to this table webhook; Clay posts enriched rows back with clayInboundToken. */
  clayWebhookUrl?: string;
  clayInboundToken?: string;
  /** Which AI agents run each morning (agency mode). */
  agents?: {
    outboundSync: boolean;
    briefing: boolean;
    followups: boolean;
    followupDays: number;
    content: boolean;
    /** 0 = Sunday … 6 = Saturday */
    contentWeekday: number;
  };
};

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  tenantId: text("tenant_id"),
  primaryDomain: text("primary_domain"),
  adminConsentAt: timestamp("admin_consent_at", { withTimezone: true }),
  lastUserSyncAt: timestamp("last_user_sync_at", { withTimezone: true }),
  settings: jsonb("settings").$type<OrgSettings>().notNull(),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    msOid: text("ms_oid"),
    email: text("email").notNull(),
    name: text("name").notNull(),
    jobTitle: text("job_title"),
    department: text("department"),
    role: text("role").$type<"admin" | "manager" | "member">().notNull().default("member"),
    active: boolean("active").notNull().default(true),
    passwordHash: text("password_hash"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const msTokens = pgTable("ms_tokens", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  scope: text("scope"),
});

export const companies = pgTable("companies", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  ownerId: uuid("owner_id").references(() => users.id),
  name: text("name").notNull(),
  domain: text("domain"),
  country: text("country"),
  industry: text("industry"),
  companyType: text("company_type"),
  notes: text("notes"),
  /** Agency mode: set when the company is (or was) a client we deliver work for. */
  clientStatus: text("client_status").$type<"active" | "paused" | "former">(),
  linkedin: text("linkedin"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    ownerId: uuid("owner_id").references(() => users.id),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    jobTitle: text("job_title"),
    email: text("email"),
    phone: text("phone"),
    country: text("country"),
    linkedin: text("linkedin"),
    source: text("source"),
    lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
    nextStep: text("next_step"),
    nextStepDate: date("next_step_date"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contacts_email_idx").on(t.email)],
);

export const deals = pgTable("deals", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  ownerId: uuid("owner_id").references(() => users.id),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  stage: text("stage").notNull(),
  priority: text("priority").$type<"P1" | "P2" | "P3">().notNull().default("P2"),
  value: numeric("value", { precision: 14, scale: 2 }),
  currency: text("currency").$type<"AED" | "SAR">().notNull().default("AED"),
  probability: integer("probability"),
  closeDate: date("close_date"),
  source: text("source"),
  leadQuality: text("lead_quality").$type<"strong" | "medium" | "weak" | "junk">(),
  region: text("region"),
  viaPartner: boolean("via_partner").notNull().default(false),
  partnerName: text("partner_name"),
  inProcurement: boolean("in_procurement").notNull().default(false),
  nextStep: text("next_step"),
  nextStepDate: date("next_step_date"),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  lostReason: text("lost_reason"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const activities = pgTable("activities", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").references(() => users.id),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
  type: text("type").$type<"note" | "email" | "call" | "meeting" | "stage" | "ai" | "file" | "transcript">().notNull(),
  subject: text("subject"),
  body: text("body"),
  externalId: text("external_id"),
  url: text("url"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  ownerId: uuid("owner_id").references(() => users.id),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  kind: text("kind").$type<"email" | "call" | "todo" | "meeting">().notNull().default("todo"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  doneAt: timestamp("done_at", { withTimezone: true }),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A signed engagement: what the client agreed to pay, usually created when a deal is won. */
export const contracts = pgTable("contracts", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  ownerId: uuid("owner_id").references(() => users.id),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  /** Who payment reminders go to (usually the client's accounts or project contact). */
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  reference: text("reference"),
  value: numeric("value", { precision: 14, scale: 2 }).notNull(),
  currency: text("currency").$type<"AED" | "SAR">().notNull().default("AED"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  status: text("status").$type<"active" | "completed" | "cancelled">().notNull().default("active"),
  notes: text("notes"),
  createdAt: createdAt(),
});

/** One instalment of a contract's payment split. "Overdue" is not stored: it is unpaid and past its due date. */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    contractId: uuid("contract_id").notNull().references(() => contracts.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status").$type<"upcoming" | "invoiced" | "paid">().notNull().default("upcoming"),
    invoiceNumber: text("invoice_number"),
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Reminder emails drafted for the client so far, and when the last one was drafted. */
    reminderCount: integer("reminder_count").notNull().default(0),
    lastReminderAt: timestamp("last_reminder_at", { withTimezone: true }),
    /** When the owner was last told this payment is coming up or late. */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("payments_contract_idx").on(t.contractId), index("payments_due_idx").on(t.dueDate)],
);

export const templates = pgTable("templates", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  ownerId: uuid("owner_id").references(() => users.id),
  scope: text("scope").$type<"team" | "personal">().notNull(),
  category: text("category").notNull(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  usedCount: integer("used_count").notNull().default(0),
  updatedAt: updatedAt(),
});

export const emailDrafts = pgTable("email_drafts", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  replyToMessageId: text("reply_to_message_id"),
  status: text("status").$type<"draft" | "sent" | "discarded">().notNull().default("draft"),
  createdBy: text("created_by").$type<"ai" | "user">().notNull().default("user"),
  createdAt: createdAt(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});

export const forecastSnapshots = pgTable("forecast_snapshots", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  weekStart: date("week_start").notNull(),
  openValue: numeric("open_value", { precision: 14, scale: 2 }).notNull(),
  weighted: numeric("weighted", { precision: 14, scale: 2 }).notNull(),
  openDeals: integer("open_deals").notNull(),
  byStage: jsonb("by_stage").$type<Record<string, { value: number; weighted: number; count: number }>>().notNull(),
  createdAt: createdAt(),
});

/** Every change the AI makes is recorded here so it can be undone. */
export const aiChanges = pgTable("ai_changes", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").references(() => users.id),
  runId: uuid("run_id").notNull(),
  entity: text("entity").$type<"deal" | "contact" | "company" | "task" | "activity" | "email_draft" | "client_card" | "content_item">().notNull(),
  entityId: uuid("entity_id").notNull(),
  action: text("action").$type<"create" | "update" | "delete">().notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  summary: text("summary").notNull(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const aiRuns = pgTable("ai_runs", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").references(() => users.id),
  source: text("source").$type<"chat" | "autopilot" | "teams">().notNull(),
  prompt: text("prompt").notNull(),
  reply: text("reply"),
  createdAt: createdAt(),
});

export const notifications = pgTable("notifications", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const auditLog = pgTable("audit_log", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  actorId: uuid("actor_id").references(() => users.id),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: createdAt(),
});

/** Personal access tokens for the MCP connection (Claude and other AI clients). Only the hash is stored. */
export const apiTokens = pgTable("api_tokens", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Agency mode: one card on a client's board (a task, a deliverable or a piece of content). */
export const clientCards = pgTable(
  "client_cards",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    column: text("column").$type<"backlog" | "todo" | "doing" | "waiting" | "done">().notNull().default("todo"),
    kind: text("kind").$type<"task" | "deliverable" | "content" | "meeting">().notNull().default("task"),
    dueDate: date("due_date"),
    position: integer("position").notNull().default(0),
    link: text("link"),
    createdBy: text("created_by").$type<"ai" | "user">().notNull().default("user"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("client_cards_company_idx").on(t.companyId)],
);

/** Marketing content: ideas and drafts for our own channels (companyId null) or for a client. */
export const contentItems = pgTable("content_items", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
  channel: text("channel").$type<"linkedin_personal" | "linkedin_company" | "article" | "case_study" | "video" | "newsletter" | "website">().notNull().default("linkedin_personal"),
  title: text("title").notNull(),
  angle: text("angle"),
  body: text("body"),
  /** A designed graphic for the post (SVG markup, 1080 wide), downloadable as PNG in the app. */
  visualSvg: text("visual_svg"),
  status: text("status").$type<"idea" | "drafting" | "ready" | "scheduled" | "posted" | "dropped">().notNull().default("idea"),
  scheduledFor: date("scheduled_for"),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  postUrl: text("post_url"),
  createdBy: text("created_by").$type<"ai" | "user">().notNull().default("user"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type User = typeof users.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Contract = typeof contracts.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type ClientCard = typeof clientCards.$inferSelect;
export type ContentItem = typeof contentItems.$inferSelect;
