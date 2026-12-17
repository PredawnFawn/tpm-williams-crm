import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Microsoft 365 integration through Microsoft Graph.
 * - Delegated tokens (per signed-in user): Outlook mail, calendar, contacts, OneDrive, Teams meetings.
 * - App-only token (after admin consent): directory sync of every organization account.
 */

export const DELEGATED_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "Mail.ReadWrite",
  "Mail.Send",
  "Calendars.ReadWrite",
  "Contacts.Read",
  "Files.ReadWrite",
  "OnlineMeetings.Read",
  "OnlineMeetingTranscript.Read.All",
];

const GRAPH = "https://graph.microsoft.com/v1.0";

function cfg() {
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  const tenant = process.env.MS_TENANT_ID || "organizations";
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  if (!clientId || !clientSecret) throw new Error("MS_CLIENT_ID and MS_CLIENT_SECRET must be set");
  return { clientId, clientSecret, tenant, appUrl };
}

export function microsoftConfigured() {
  return Boolean(process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);
}

export function authorizeUrl(state: string) {
  const { clientId, tenant, appUrl } = cfg();
  const p = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: `${appUrl}/api/auth/callback`,
    response_mode: "query",
    scope: DELEGATED_SCOPES.join(" "),
    state,
    prompt: "select_account",
  });
  return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${p}`;
}

/** Org-wide admin consent: a Microsoft 365 global admin approves the app once for every account. */
export function adminConsentUrl(state: string) {
  const { clientId, tenant, appUrl } = cfg();
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${appUrl}/api/admin/consent/callback`,
    state,
    scope: "https://graph.microsoft.com/.default",
  });
  return `https://login.microsoftonline.com/${tenant}/v2.0/adminconsent?${p}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

async function tokenRequest(tenant: string, body: Record<string, string>) {
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) throw new Error(`Microsoft token error: ${json.error_description || json.error || res.status}`);
  return json;
}

export async function exchangeCode(code: string) {
  const { clientId, clientSecret, tenant, appUrl } = cfg();
  return tokenRequest(tenant, {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: `${appUrl}/api/auth/callback`,
    scope: DELEGATED_SCOPES.join(" "),
  });
}

export async function saveTokens(userId: string, t: TokenResponse) {
  const row = {
    userId,
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (t.expires_in - 60) * 1000),
    scope: t.scope ?? null,
  };
  await db
    .insert(schema.msTokens)
    .values(row)
    .onConflictDoUpdate({
      target: schema.msTokens.userId,
      set: { ...row, refreshToken: t.refresh_token ?? undefined },
    });
}

export class NotConnectedError extends Error {
  constructor() {
    super("This user has not connected Microsoft 365 yet. Sign out and sign in with Microsoft.");
  }
}

async function delegatedToken(userId: string) {
  const row = await db.query.msTokens.findFirst({ where: eq(schema.msTokens.userId, userId) });
  if (!row) throw new NotConnectedError();
  if (row.expiresAt.getTime() > Date.now()) return row.accessToken;
  if (!row.refreshToken) throw new NotConnectedError();
  const { clientId, clientSecret, tenant } = cfg();
  const t = await tokenRequest(tenant, {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: row.refreshToken,
    scope: DELEGATED_SCOPES.join(" "),
  });
  await saveTokens(userId, t);
  return t.access_token;
}

/** Call Microsoft Graph as the signed-in user. */
export async function graph<T = unknown>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  const token = await delegatedToken(userId);
  const res = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body && !(init.body instanceof ArrayBuffer) && !(init.body instanceof Uint8Array)
        ? { "Content-Type": "application/json" }
        : {}),
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  if (res.status === 202 || res.status === 204) return undefined as T;
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 429) throw new Error("Microsoft's rate limit for your account is used up for now. Wait a minute and refresh.");
    throw new Error(`Microsoft Graph ${res.status}: ${text.slice(0, 300)}`);
  }
  const ct = res.headers.get("content-type") || "";
  return (ct.includes("json") ? res.json() : res.text()) as Promise<T>;
}

/** App-only token for org-wide directory sync (needs admin consent for User.Read.All). */
export async function appToken(tenantId: string) {
  const { clientId, clientSecret } = cfg();
  const t = await tokenRequest(tenantId, {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
    scope: "https://graph.microsoft.com/.default",
  });
  return t.access_token;
}

export async function graphApp<T = unknown>(tenantId: string, path: string): Promise<T> {
  const token = await appToken(tenantId);
  const res = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Microsoft Graph ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json() as Promise<T>;
}

export function decodeIdToken(idToken: string): Record<string, string> {
  const part = idToken.split(".")[1];
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

/** Post a card to the organization's Teams channel (Teams Workflows / incoming webhook URL set in Admin). */
export async function postToTeams(webhookUrl: string | undefined, title: string, text: string, link?: string) {
  if (!webhookUrl) return false;
  const card = {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", size: "Medium", weight: "Bolder", text: title, wrap: true },
            { type: "TextBlock", text, wrap: true },
          ],
          actions: link ? [{ type: "Action.OpenUrl", title: "Open in CRM", url: link }] : [],
        },
      },
    ],
  };
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(card),
  });
  return res.ok;
}
