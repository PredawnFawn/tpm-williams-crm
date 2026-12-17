import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Google Workspace integration: Google sign-in, Gmail and Google Calendar, all as the signed-in person.
 * Tokens are kept in the same per-user token table the Microsoft integration uses (one provider per deployment).
 */

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  // Read, label and send mail. Sending still only happens when a person taps Send in the CRM.
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/calendar.events",
];

function cfg() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  if (!clientId || !clientSecret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set");
  return { clientId, clientSecret, appUrl };
}

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function googleAuthorizeUrl(state: string) {
  const { clientId, appUrl } = cfg();
  const p = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: `${appUrl}/api/auth/callback`,
    scope: GOOGLE_SCOPES.join(" "),
    state,
    access_type: "offline",
    // Always ask, so Google returns a refresh token and the person can tick Gmail and Calendar access.
    prompt: "consent select_account",
    include_granted_scopes: "true",
  });
  if (process.env.GOOGLE_WORKSPACE_DOMAIN) p.set("hd", process.env.GOOGLE_WORKSPACE_DOMAIN);
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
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

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) throw new Error(`Google sign-in error: ${json.error_description || json.error || res.status}`);
  return json;
}

export async function googleExchangeCode(code: string) {
  const { clientId, clientSecret, appUrl } = cfg();
  return tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: `${appUrl}/api/auth/callback`,
  });
}

export async function saveGoogleTokens(userId: string, t: TokenResponse) {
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
      // Google only returns a refresh token on consent; keep the old one otherwise.
      set: { ...row, refreshToken: t.refresh_token ?? undefined },
    });
}

export class GoogleNotConnectedError extends Error {
  constructor() {
    super("Google is not connected for this person yet. Sign out and sign in with Google.");
  }
}

async function accessToken(userId: string) {
  const row = await db.query.msTokens.findFirst({ where: eq(schema.msTokens.userId, userId) });
  if (!row) throw new GoogleNotConnectedError();
  if (row.expiresAt.getTime() > Date.now()) return row.accessToken;
  if (!row.refreshToken) throw new GoogleNotConnectedError();
  const { clientId, clientSecret } = cfg();
  const t = await tokenRequest({ client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: row.refreshToken });
  await saveGoogleTokens(userId, t);
  return t.access_token;
}

/** Call a Google API as the signed-in person. */
export async function gapi<T = unknown>(userId: string, url: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken(userId);
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers || {}) },
    cache: "no-store",
  });
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 429) throw new Error("Google's rate limit for your account is used up for now. Wait a minute and refresh.");
    if (res.status === 403 && /insufficient|scope/i.test(text)) throw new Error("Google access is missing a permission. Sign out, sign in with Google again and tick every box.");
    throw new Error(`Google ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

export function decodeGoogleIdToken(idToken: string): Record<string, string> {
  return JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
}
