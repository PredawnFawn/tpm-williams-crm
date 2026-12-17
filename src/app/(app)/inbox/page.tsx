import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { Inbox, Send, Star, FileText, Mail, ExternalLink } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { settingsOf } from "@/lib/queries";
import { getMail, listMail, type MailMessage } from "@/lib/mail";
import { mailName, isGoogle } from "@/lib/brand";
import { relTime } from "@/lib/format";
import { Empty } from "@/components/ui";
import { AiButton } from "@/components/ai";
import { SubmitButton } from "@/components/client-forms";
import { FileEmailsButton, DiscardDraft } from "@/components/inbox-client";
import { saveDraft, sendDraft } from "../actions";

export const metadata = { title: "Inbox" };

const FOLDERS = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "sent", label: "Sent", icon: Send },
  { key: "starred", label: isGoogle ? "Starred" : "Flagged", icon: Star },
  { key: "drafts", label: "CRM drafts", icon: FileText },
  { key: "all", label: "All mail", icon: Mail },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ folder?: string; id?: string; q?: string; filter?: string; draft?: string; write?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const s = settingsOf(user);
  const folder = sp.folder ?? "inbox";
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ folder, ...(sp.q ? { q: sp.q } : {}), ...(sp.filter ? { filter: sp.filter } : {}) });
    for (const [k, v] of Object.entries(o)) { if (v === undefined) p.delete(k); else p.set(k, v); }
    return `/inbox?${p}`;
  };

  const drafts = await db.select().from(schema.emailDrafts).where(and(eq(schema.emailDrafts.userId, user.id), eq(schema.emailDrafts.status, "draft"))).orderBy(desc(schema.emailDrafts.createdAt));

  let messages: MailMessage[] = [];
  let error: string | null = null;
  if (!s.integrations.outlookMail) error = `${mailName} is switched off for the organization. An admin can switch it on in the admin panel.`;
  else if (folder !== "drafts") {
    try {
      messages = await listMail(user.id, folder, sp.q);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  // Which senders are CRM contacts ("Client")?
  const contactEmails = new Set(
    (await db.select({ email: schema.contacts.email }).from(schema.contacts).where(eq(schema.contacts.orgId, user.orgId))).map((c) => c.email?.toLowerCase()).filter(Boolean) as string[],
  );
  const isClient = (m: MailMessage) => contactEmails.has(m.from?.emailAddress.address.toLowerCase() ?? "");
  if (sp.filter === "client") messages = messages.filter(isClient);
  if (sp.filter === "unread") messages = messages.filter((m) => !m.isRead);

  const open = sp.id ? await getMail(user.id, sp.id).catch(() => null) : null;
  const openDraft = sp.draft ? drafts.find((d) => d.id === sp.draft) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[440px_1fr]">
      <section className="card flex max-h-[calc(100vh-11rem)] flex-col p-5">
        <h1 className="text-3xl font-semibold">Inbox</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          <FileEmailsButton messages={messages.filter(isClient).map((m) => ({ id: m.id, from: m.from!.emailAddress.address, subject: m.subject, receivedDateTime: m.receivedDateTime }))} />
          <Link href={href({})} className="btn">Sync now</Link>
          <Link href={href({ write: "1", id: undefined, draft: undefined })} className="btn-primary">Write</Link>
        </div>
        <div className="mt-4 flex flex-wrap gap-1 rounded-xl border border-border p-1">
          {FOLDERS.map((f) => (
            <Link key={f.key} href={`/inbox?folder=${f.key}`} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm ${folder === f.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground"}`}>
              <f.icon size={14} /> {f.label}{f.key === "drafts" && drafts.length > 0 && ` ${drafts.length}`}
            </Link>
          ))}
        </div>
        <form className="mt-3">
          <input type="hidden" name="folder" value={folder} />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Search mail" aria-label="Search mail" className="input" />
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          {[{ k: undefined, l: "All" }, { k: "unread", l: "Unread" }, { k: "client", l: "Client" }].map((f) => (
            <Link key={f.l} href={href({ filter: f.k })} className={`chip ${sp.filter === f.k ? "border-rose-400" : "text-muted"}`}>{f.l}</Link>
          ))}
        </div>
        <div className="mt-3 flex-1 overflow-y-auto">
          {folder === "drafts" ? (
            drafts.length === 0 ? <Empty>No drafts waiting for you.</Empty> : (
              <ul className="divide-y divide-border">
                {drafts.map((d) => (
                  <li key={d.id}>
                    <Link href={`/inbox?folder=drafts&draft=${d.id}`} className={`block px-2 py-3 hover:bg-surface-2/50 ${sp.draft === d.id ? "bg-surface-2/70" : ""}`}>
                      <p className="flex justify-between text-sm"><span className="font-medium">To {d.to}</span><span className="text-muted">{d.createdBy === "ai" ? "AI draft" : "Draft"}</span></p>
                      <p className="truncate text-sm">{d.subject}</p>
                      <p className="truncate text-sm text-muted">{d.body}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          ) : error ? (
            <Empty>{error}</Empty>
          ) : messages.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="divide-y divide-border">
              {messages.map((m) => (
                <li key={m.id}>
                  <Link href={href({ id: m.id, write: undefined })} className={`block px-2 py-3 hover:bg-surface-2/50 ${sp.id === m.id ? "bg-surface-2/70" : ""}`}>
                    <p className="flex justify-between gap-2 text-sm">
                      <span className={`truncate ${m.isRead ? "" : "font-semibold"}`}>{folder === "sent" ? `To ${m.toRecipients?.[0]?.emailAddress.name ?? ""}` : m.from?.emailAddress.name}</span>
                      <span className="shrink-0 text-muted">{relTime(m.receivedDateTime)}</span>
                    </p>
                    <p className={`truncate text-sm ${m.isRead ? "" : "font-semibold"}`}>{m.subject || "(no subject)"} {isClient(m) && <span className="badge ml-1 bg-rose-500/15 text-rose-300">Client</span>}</p>
                    <p className="truncate text-sm text-muted">{m.bodyPreview}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="card min-h-[60vh] p-6">
        {sp.write || openDraft ? (
          <form action={openDraft ? sendDraft : saveDraft} className="space-y-3">
            <h2 className="text-xl font-semibold">{openDraft ? "Review and send" : "Write"}</h2>
            {openDraft && <input type="hidden" name="id" value={openDraft.id} />}
            <input name="to" required type="text" defaultValue={openDraft?.to ?? ""} placeholder="To" aria-label="To" className="input" />
            <input name="subject" required defaultValue={openDraft?.subject ?? ""} placeholder="Subject" aria-label="Subject" className="input" />
            <textarea name="body" required defaultValue={openDraft?.body ?? ""} placeholder="Message" aria-label="Message" className="input h-80" />
            <div className="flex items-center gap-3">
              <SubmitButton>{openDraft ? `Send from my ${mailName}` : "Save draft"}</SubmitButton>
              {openDraft && <DiscardDraft id={openDraft.id} />}
              <p className="text-sm text-muted">{openDraft ? "Nothing is sent until you tap Send." : "Save it, then review and send."}</p>
            </div>
          </form>
        ) : open ? (
          <article>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{open.subject || "(no subject)"}</h2>
                <p className="mt-1 text-sm text-muted">{open.from?.emailAddress.name} &lt;{open.from?.emailAddress.address}&gt; · {relTime(open.receivedDateTime)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <AiButton label="Write the reply" prompt={`Draft a reply to this email from ${open.from?.emailAddress.name} <${open.from?.emailAddress.address}> with subject "${open.subject}". Use what the CRM knows about them.`} />
                <AiButton label="File it on a deal" prompt={`File this email from ${open.from?.emailAddress.address} on the right deal: log it as an email activity, update the next step if needed and set a follow-up task. Create the contact if they are missing.`} />
                {open.webLink && <a href={open.webLink} target="_blank" rel="noreferrer" className="btn-ghost"><ExternalLink size={14} /> {mailName}</a>}
              </div>
            </div>
            <pre className="mt-6 whitespace-pre-wrap font-sans text-sm leading-6" data-ai-context>{open.body?.content}</pre>
            <AiContext text={`From: ${open.from?.emailAddress.name} <${open.from?.emailAddress.address}>\nSubject: ${open.subject}\nReceived: ${open.receivedDateTime}\n\n${open.body?.content ?? ""}`} />
          </article>
        ) : (
          <Empty>Pick an email to read it here. Your AI can write the reply, file it on a deal or set a follow-up.</Empty>
        )}
      </section>
    </div>
  );
}

/** Passes the open email to the AI bar as context for the next request. */
function AiContext({ text }: { text: string }) {
  return <script type="application/json" id="ai-page-context" dangerouslySetInnerHTML={{ __html: JSON.stringify(text.slice(0, 60000)).replace(/</g, "\\u003c") }} />;
}
