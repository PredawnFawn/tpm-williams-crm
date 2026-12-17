import "server-only";
import { graph } from "./microsoft";

/* ---------- Teams meetings & transcripts ---------- */

type CalEvent = {
  id: string;
  subject: string;
  start: { dateTime: string };
  end: { dateTime: string };
  isOnlineMeeting: boolean;
  onlineMeeting?: { joinUrl?: string } | null;
  attendees?: { emailAddress: { address: string; name: string } }[];
};

export async function recentTeamsMeetings(userId: string, days = 14) {
  const end = new Date();
  const start = new Date(Date.now() - days * 86400000);
  const r = await graph<{ value: CalEvent[] }>(
    userId,
    `/me/calendarView?startDateTime=${start.toISOString()}&endDateTime=${end.toISOString()}&$select=subject,start,end,isOnlineMeeting,onlineMeeting,attendees&$orderby=start/dateTime desc&$top=25`,
    { headers: { Prefer: 'outlook.timezone="UTC"' } },
  );
  return r.value.filter((e) => e.isOnlineMeeting && e.onlineMeeting?.joinUrl);
}

/** Returns the meeting transcript as plain text, or null if Teams has none for this meeting. */
export async function meetingTranscript(userId: string, joinUrl: string) {
  const m = await graph<{ value: { id: string }[] }>(
    userId,
    `/me/onlineMeetings?$filter=JoinWebUrl eq '${encodeURIComponent(joinUrl).replace(/'/g, "''")}'`,
  );
  const meetingId = m.value[0]?.id;
  if (!meetingId) return null;
  const t = await graph<{ value: { id: string; createdDateTime: string }[] }>(userId, `/me/onlineMeetings/${meetingId}/transcripts`);
  const latest = t.value.sort((a, b) => b.createdDateTime.localeCompare(a.createdDateTime))[0];
  if (!latest) return null;
  const vtt = await graph<string>(userId, `/me/onlineMeetings/${meetingId}/transcripts/${latest.id}/content?$format=text/vtt`);
  return vttToText(String(vtt));
}

export function vttToText(vtt: string) {
  return vtt
    .split(/\r?\n/)
    .filter((l) => l && l !== "WEBVTT" && !/-->/.test(l) && !/^\d+$/.test(l))
    .map((l) => l.replace(/<v ([^>]+)>/g, "$1: ").replace(/<\/v>/g, ""))
    .join("\n");
}

/* ---------- OneDrive / SharePoint files ---------- */

export async function uploadToOneDrive(userId: string, folder: string, filename: string, data: ArrayBuffer) {
  const safe = (x: string) => x.replace(/[\\/:*?"<>|#%]/g, "-").trim().slice(0, 120);
  const path = `TPM CRM/${safe(folder)}/${safe(filename)}`;
  const item = await graph<{ id: string; webUrl: string; name: string }>(
    userId,
    `/me/drive/root:/${path.split("/").map(encodeURIComponent).join("/")}:/content`,
    { method: "PUT", body: data, headers: { "Content-Type": "application/octet-stream" } },
  );
  // Organization-scoped view link, so colleagues can open it without attachments.
  try {
    const link = await graph<{ link: { webUrl: string } }>(userId, `/me/drive/items/${item.id}/createLink`, {
      method: "POST",
      body: JSON.stringify({ type: "view", scope: "organization" }),
    });
    return { name: item.name, url: link.link.webUrl };
  } catch {
    return { name: item.name, url: item.webUrl };
  }
}

/* ---------- Outlook mail ---------- */

export type MailMessage = {
  id: string;
  subject: string;
  bodyPreview: string;
  receivedDateTime: string;
  isRead: boolean;
  flag?: { flagStatus: string };
  from?: { emailAddress: { address: string; name: string } };
  toRecipients?: { emailAddress: { address: string; name: string } }[];
  categories?: string[];
  webLink?: string;
  conversationId?: string;
};

const FOLDERS: Record<string, string> = {
  inbox: "/me/mailFolders/inbox/messages",
  sent: "/me/mailFolders/sentitems/messages",
  drafts: "/me/mailFolders/drafts/messages",
  all: "/me/messages",
  starred: "/me/messages",
};

export async function listMail(userId: string, folder: string, q?: string) {
  const base = FOLDERS[folder] ?? FOLDERS.inbox;
  const p = new URLSearchParams({
    $select: "id,subject,bodyPreview,receivedDateTime,isRead,flag,from,toRecipients,categories,webLink,conversationId",
    $top: "40",
  });
  if (q) p.set("$search", `"${q.replace(/"/g, "")}"`);
  else p.set("$orderby", "receivedDateTime desc");
  if (folder === "starred") p.set("$filter", "flag/flagStatus eq 'flagged'");
  const r = await graph<{ value: MailMessage[] }>(userId, `${base}?${p}`, q ? { headers: { ConsistencyLevel: "eventual" } } : {});
  return r.value;
}

export async function getMail(userId: string, id: string) {
  return graph<MailMessage & { body: { content: string; contentType: string }; uniqueBody?: { content: string } }>(
    userId,
    `/me/messages/${id}?$select=id,subject,body,uniqueBody,receivedDateTime,from,toRecipients,ccRecipients,webLink,conversationId`,
    { headers: { Prefer: 'outlook.body-content-type="text"' } },
  );
}

/** Outlook contacts, for importing into the CRM. */
export async function listOutlookContacts(userId: string) {
  const r = await graph<{ value: { givenName: string; surname: string; emailAddresses: { address: string }[]; jobTitle: string; companyName: string; mobilePhone: string; businessPhones: string[] }[] }>(
    userId,
    "/me/contacts?$top=500&$select=givenName,surname,emailAddresses,jobTitle,companyName,mobilePhone,businessPhones",
  );
  return r.value;
}

export async function createCalendarReminder(userId: string, subject: string, when: Date, body?: string) {
  const end = new Date(when.getTime() + 15 * 60000);
  return graph(userId, "/me/events", {
    method: "POST",
    body: JSON.stringify({
      subject,
      body: { contentType: "Text", content: body ?? "" },
      start: { dateTime: when.toISOString().slice(0, 19), timeZone: "UTC" },
      end: { dateTime: end.toISOString().slice(0, 19), timeZone: "UTC" },
      isReminderOn: true,
      reminderMinutesBeforeStart: 15,
      showAs: "free",
    }),
  });
}
