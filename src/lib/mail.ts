import "server-only";
import { isGoogle } from "./brand";
import { gapi } from "./google";
import { graph } from "./microsoft";
import { getMail as graphGetMail, listMail as graphListMail, createCalendarReminder as graphReminder, type MailMessage } from "./m365";

/**
 * Mail and calendar for whichever provider this deployment uses (Outlook or Gmail).
 * Everything returns the same shapes, so pages do not need to know which one it is.
 */

export type { MailMessage };
export type OpenMail = MailMessage & { body: { content: string } };
export type CalendarItem = { id: string; subject: string; start: string; link: string; online: boolean };

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary";

type GHeader = { name: string; value: string };
type GPart = { mimeType: string; body?: { data?: string }; parts?: GPart[]; headers?: GHeader[] };
type GMessage = { id: string; threadId: string; labelIds?: string[]; snippet: string; internalDate: string; payload: GPart & { headers: GHeader[] } };

function header(m: GMessage, name: string) {
  return m.payload.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

/** "Jane Doe <jane@x.com>" -> { name, address } */
function parseAddress(raw: string) {
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || m[2], address: m[2].trim() };
  const a = raw.trim();
  return { name: a, address: a };
}

function addresses(raw: string) {
  return raw.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim()).filter(Boolean).map((x) => ({ emailAddress: parseAddress(x) }));
}

function fromGmail(m: GMessage): MailMessage {
  return {
    id: m.id,
    subject: header(m, "Subject"),
    bodyPreview: decodeEntities(m.snippet),
    receivedDateTime: new Date(Number(m.internalDate)).toISOString(),
    isRead: !m.labelIds?.includes("UNREAD"),
    flag: { flagStatus: m.labelIds?.includes("STARRED") ? "flagged" : "notFlagged" },
    from: { emailAddress: parseAddress(header(m, "From")) },
    toRecipients: addresses(header(m, "To")),
    webLink: `https://mail.google.com/mail/u/0/#all/${m.threadId}`,
    conversationId: m.threadId,
  };
}

function decodeEntities(s: string) {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function b64(data?: string) {
  return data ? Buffer.from(data, "base64url").toString("utf8") : "";
}

function bodyText(p: GPart): string {
  if (p.mimeType === "text/plain" && p.body?.data) return b64(p.body.data);
  for (const c of p.parts ?? []) {
    const t = bodyText(c);
    if (t) return t;
  }
  if (p.mimeType === "text/html" && p.body?.data) {
    return b64(p.body.data).replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  return "";
}

const GMAIL_QUERY: Record<string, string> = { inbox: "in:inbox", sent: "in:sent", starred: "is:starred", all: "" };

async function gmailList(userId: string, folder: string, q?: string, max = 30) {
  const query = [GMAIL_QUERY[folder] ?? "in:inbox", q ?? ""].join(" ").trim();
  const list = await gapi<{ messages?: { id: string }[] }>(userId, `${GMAIL}/messages?${new URLSearchParams({ q: query, maxResults: String(max) })}`);
  const ids = list.messages?.map((m) => m.id) ?? [];
  const meta = new URLSearchParams({ format: "metadata" });
  for (const h of ["From", "To", "Subject", "Date"]) meta.append("metadataHeaders", h);
  // In groups of 10, to stay inside Gmail's per-second quota.
  const msgs: GMessage[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    msgs.push(...(await Promise.all(ids.slice(i, i + 10).map((id) => gapi<GMessage>(userId, `${GMAIL}/messages/${id}?${meta}`)))));
  }
  return msgs.map(fromGmail);
}

export async function listMail(userId: string, folder: string, q?: string, max = 30): Promise<MailMessage[]> {
  if (isGoogle) return gmailList(userId, folder, q, max);
  // Outlook search has no date operators like Gmail's "newer_than:"; list the latest instead.
  return graphListMail(userId, folder, q && !/newer_than:/.test(q) ? q : undefined);
}

export async function getMail(userId: string, id: string): Promise<OpenMail> {
  if (!isGoogle) {
    const m = await graphGetMail(userId, id);
    return { ...m, body: { content: m.body?.content ?? "" } };
  }
  const m = await gapi<GMessage>(userId, `${GMAIL}/messages/${id}?format=full`);
  // Opening an email in the CRM marks it read, as it would in Gmail.
  if (m.labelIds?.includes("UNREAD")) {
    await gapi(userId, `${GMAIL}/messages/${id}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["UNREAD"] }) }).catch(() => {});
  }
  return { ...fromGmail(m), body: { content: bodyText(m.payload) } };
}

/** Encode a header value that may contain non-ASCII characters (RFC 2047). */
function mimeWord(s: string) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

/** Send through the person's own mailbox. Only ever called after a person taps Send. */
export async function sendMail(userId: string, msg: { to: string; subject: string; body: string; replyToMessageId?: string | null }) {
  const to = msg.to.split(/[;,]/).map((a) => a.trim()).filter(Boolean);
  if (!isGoogle) {
    const message = { subject: msg.subject, body: { contentType: "Text", content: msg.body }, toRecipients: to.map((address) => ({ emailAddress: { address } })) };
    if (msg.replyToMessageId) {
      await graph(userId, `/me/messages/${msg.replyToMessageId}/reply`, { method: "POST", body: JSON.stringify({ message: { toRecipients: message.toRecipients }, comment: msg.body }) });
    } else {
      await graph(userId, "/me/sendMail", { method: "POST", body: JSON.stringify({ message, saveToSentItems: true }) });
    }
    return;
  }
  const headers = [`To: ${to.join(", ")}`, `Subject: ${mimeWord(msg.subject)}`, "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: 8bit"];
  let threadId: string | undefined;
  if (msg.replyToMessageId) {
    const meta = new URLSearchParams({ format: "metadata" });
    meta.append("metadataHeaders", "Message-ID");
    meta.append("metadataHeaders", "References");
    const orig = await gapi<GMessage>(userId, `${GMAIL}/messages/${msg.replyToMessageId}?${meta}`);
    const mid = header(orig, "Message-ID");
    threadId = orig.threadId;
    if (mid) headers.push(`In-Reply-To: ${mid}`, `References: ${[header(orig, "References"), mid].filter(Boolean).join(" ")}`);
  }
  const raw = Buffer.from(`${headers.join("\r\n")}\r\n\r\n${msg.body}`, "utf8").toString("base64url");
  await gapi(userId, `${GMAIL}/messages/send`, { method: "POST", body: JSON.stringify({ raw, ...(threadId ? { threadId } : {}) }) });
}

/** The last emails this person sent, as plain text: what the Company brain learns outbound style from. */
export async function sentSamples(userId: string, max = 25, q?: string) {
  const list = await listMail(userId, "sent", q);
  const picked = list.slice(0, max);
  const full = await Promise.all(picked.map((m) => getMail(userId, m.id).catch(() => null)));
  return full.filter((m): m is OpenMail => Boolean(m)).map((m) => ({
    to: m.toRecipients?.map((r) => r.emailAddress.address).join(", ") ?? "",
    subject: m.subject,
    date: m.receivedDateTime,
    // Drop quoted history and signatures beyond the first ~1500 characters.
    body: m.body.content.split(/\n(?:On .+ wrote:|-{2,} ?Original Message|From: )/)[0].slice(0, 1500),
  }));
}

/** Today's meetings on the person's own calendar, earliest first. */
export async function todaysEvents(userId: string): Promise<CalendarItem[]> {
  const start = new Date();
  const end = new Date();
  end.setHours(23, 59, 59);
  if (isGoogle) {
    type GEvent = { id: string; summary?: string; start: { dateTime?: string; date?: string }; htmlLink: string; hangoutLink?: string; conferenceData?: unknown };
    const r = await gapi<{ items: GEvent[] }>(userId, `${GCAL}/events?${new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "5" })}`);
    return r.items.map((e) => ({ id: e.id, subject: e.summary ?? "(no title)", start: e.start.dateTime ?? e.start.date ?? "", link: e.htmlLink, online: Boolean(e.hangoutLink || e.conferenceData) }));
  }
  type GraphEvent = { id: string; subject: string; start: { dateTime: string }; webLink: string; isOnlineMeeting?: boolean };
  const r = await graph<{ value: GraphEvent[] }>(
    userId,
    `/me/calendarView?startDateTime=${start.toISOString()}&endDateTime=${end.toISOString()}&$select=subject,start,webLink,isOnlineMeeting&$orderby=start/dateTime&$top=5`,
    { headers: { Prefer: 'outlook.timezone="UTC"' } },
  );
  return r.value.map((e) => ({ id: e.id, subject: e.subject, start: e.start.dateTime.endsWith("Z") ? e.start.dateTime : `${e.start.dateTime}Z`, link: e.webLink, online: Boolean(e.isOnlineMeeting) }));
}

export async function createCalendarReminder(userId: string, subject: string, when: Date, body?: string) {
  if (!isGoogle) return graphReminder(userId, subject, when, body);
  const end = new Date(when.getTime() + 15 * 60000);
  return gapi(userId, `${GCAL}/events`, {
    method: "POST",
    body: JSON.stringify({
      summary: subject,
      description: body ?? "",
      start: { dateTime: when.toISOString() },
      end: { dateTime: end.toISOString() },
      transparency: "transparent",
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
    }),
  });
}
