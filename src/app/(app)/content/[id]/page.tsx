import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ExternalLink } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { AiActions } from "@/components/ai";
import { SubmitButton } from "@/components/client-forms";
import { Field } from "@/components/forms";
import { CopyText, DownloadVisual, Visual } from "@/components/visual";
import { deleteContent, saveContent } from "../actions";
import { CHANNEL_LABEL } from "../labels";

export const metadata = { title: "Content" };

export default async function ContentItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const item = await db.query.contentItems.findFirst({ where: and(eq(schema.contentItems.orgId, user.orgId), eq(schema.contentItems.id, id)) });
  if (!item) notFound();
  const client = item.companyId ? await db.query.companies.findFirst({ where: eq(schema.companies.id, item.companyId) }) : null;
  const who = client ? `${client.name} (company id ${client.id}, write in their voice for their company page)` : "me (my own voice from the Company brain)";
  const ref = `content item id ${item.id}, "${item.title}"`;

  return (
    <div className="max-w-6xl">
      <Link href="/content" className="text-sm text-muted hover:text-foreground">Content</Link>
      <h1 className="mb-1 text-3xl font-semibold tracking-tight">{item.title}</h1>
      <p className="mb-5 text-sm text-muted">{CHANNEL_LABEL[item.channel]} · for {client ? client.name : "us"} · {item.createdBy === "ai" ? "written by AI" : "added by hand"}</p>
      <div className="mb-5">
        <AiActions actions={[
          { label: item.body ? "Rewrite it" : "Write the post", prompt: `${item.body ? "Rewrite" : "Write"} ${ref} for ${who}. Keep the angle${item.angle ? ` ("${item.angle}")` : ""}. Make the first line a strong hook, keep it under 220 words, no hashtags spam (at most 3). Save it with update_content and set status ready.` },
          { label: item.visualSvg ? "New visual" : "Design the visual", prompt: `Design a new visual for ${ref} and save it with update_content (visualSvg). Try a different layout from the current one: for example a bold quote card, a numbered list slide, or a big statistic.` },
          { label: "Make it shorter", prompt: `Shorten ${ref} by about half without losing the point, and save it.` },
          { label: "Turn into a carousel", prompt: `Turn ${ref} into a 5-slide LinkedIn carousel: write the slide texts into the body (Slide 1 … Slide 5) and design slide 1 as the visual. Save it.` },
        ]} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section>
          {item.visualSvg ? (
            <>
              <Visual svg={item.visualSvg} name={item.title} />
              <div className="mt-3"><DownloadVisual svg={item.visualSvg} name={item.title} /></div>
            </>
          ) : (
            <div className="card flex aspect-[4/5] items-center justify-center p-8 text-center text-sm text-muted">No visual yet. Press “Design the visual” above.</div>
          )}
        </section>
        <form action={saveContent.bind(null, item.id)} className="card space-y-4 p-6">
          <Field label="Title"><input name="title" defaultValue={item.title} className="input" /></Field>
          <Field label="Angle"><textarea name="angle" defaultValue={item.angle ?? ""} rows={2} className="input" /></Field>
          <label className="block">
            <span className="label">Post</span>
            <textarea name="body" defaultValue={item.body ?? ""} rows={14} placeholder="The AI writes the post here when you press Write the post." className="input resize-y leading-6" />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Status">
              <select name="status" defaultValue={item.status} className="input">
                {["idea", "drafting", "ready", "scheduled", "posted", "dropped"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Post on"><input name="scheduledFor" type="date" defaultValue={item.scheduledFor ?? ""} className="input" /></Field>
            <Field label="Link once posted"><input name="postUrl" defaultValue={item.postUrl ?? ""} placeholder="https://linkedin.com/…" className="input" /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton>Save</SubmitButton>
            {item.body && <CopyText text={item.body} />}
            {item.postUrl && <a href={item.postUrl} target="_blank" rel="noreferrer" className="btn-ghost"><ExternalLink size={14} /> Open post</a>}
            <span className="flex-1" />
            <button formAction={deleteContent.bind(null, item.id)} className="btn-ghost text-red-300">Delete</button>
          </div>
          <p className="text-xs text-muted">Nothing is posted automatically. Copy the text, download the visual, and post it on LinkedIn; then set the status to posted.</p>
        </form>
      </div>
    </div>
  );
}
