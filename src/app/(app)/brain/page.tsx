import { requireUser } from "@/lib/session";
import { profileOf } from "@/lib/settings";
import { brand, mailName } from "@/lib/brand";
import { relTime } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { learnFromEmail, learnFromWebsite, saveBrain } from "./actions";

export const metadata = { title: "Company brain" };

const SECTIONS: { key: "about" | "offer" | "idealClients" | "tone" | "outbound" | "proof" | "dontSay"; label: string; hint: string; rows: number }[] = [
  { key: "about", label: "Who we are", hint: "The company in a few sentences: what, where, who runs it.", rows: 4 },
  { key: "offer", label: "What we sell", hint: "Each service or package, what is included and how it is priced or sold.", rows: 6 },
  { key: "idealClients", label: "Ideal clients", hint: "Industries, size, region, signs that a company needs us, and the job titles of the people who buy.", rows: 6 },
  { key: "tone", label: "Tone of voice", hint: "How we write. Example phrases help.", rows: 4 },
  { key: "outbound", label: "How we do outbound", hint: "Subject lines, how the first line is personalised, the offer, the call to action, follow-ups.", rows: 7 },
  { key: "proof", label: "Proof points", hint: "Clients, results and credentials the AI may mention.", rows: 3 },
  { key: "dontSay", label: "Never say", hint: "Words, claims or topics to avoid.", rows: 2 },
];

export default async function BrainPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const { ok, error } = await searchParams;
  const p = profileOf(user.org.settings);
  const isAdmin = user.role === "admin";
  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Company brain"
        subtitle={`What the AI knows about ${user.org.name}. It reads this before every reply, email draft, piece of research and post.${p.updatedAt ? ` Last changed ${relTime(new Date(p.updatedAt))}.` : ""}`}
      />
      {ok && <p className="mb-4 whitespace-pre-wrap rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300" role="status">{ok}</p>}
      {error && <p className="mb-4 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error}</p>}

      {isAdmin && (
        <section className="card mb-6 p-6">
          <h2 className="text-xl font-semibold">Teach it</h2>
          <p className="mt-1 text-sm text-muted">Let the AI learn on its own, then check and correct what it wrote below. Each takes about a minute.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <form action={learnFromWebsite} className="rounded-xl border border-border p-4">
              <p className="font-medium">From the website</p>
              <p className="mb-3 text-sm text-muted">Reads your site and fills in who you are, what you sell, who for and how you sound.</p>
              <div className="flex gap-2">
                <input name="website" defaultValue={p.website} placeholder="https://…" aria-label="Website" className="input" />
                <SubmitButton className="btn shrink-0">Learn</SubmitButton>
              </div>
            </form>
            <form action={learnFromEmail} className="rounded-xl border border-border p-4">
              <p className="font-medium">From your sent email</p>
              <p className="mb-3 text-sm text-muted">Studies your last 25 sent emails in {mailName} and writes down your outbound playbook and writing style.</p>
              <SubmitButton className="btn">Learn from my {mailName}</SubmitButton>
            </form>
          </div>
          <p className="mt-3 text-sm text-muted">You can also just tell the assistant things like “remember that we never discount the Modernisation package”.</p>
        </section>
      )}

      <form action={saveBrain} className="card space-y-5 p-6">
        <Field label="Website"><input name="website" defaultValue={p.website} disabled={!isAdmin} className="input" /></Field>
        {SECTIONS.map((sct) => (
          <label key={sct.key} className="block">
            <span className="label">{sct.label}</span>
            <span className="mb-1.5 block text-xs text-muted">{sct.hint}</span>
            <textarea name={sct.key} defaultValue={p[sct.key]} rows={sct.rows} disabled={!isAdmin} className="input resize-y leading-6" />
          </label>
        ))}
        {p.learnedFromEmail && (
          <label className="block">
            <span className="label">Learned from sent email</span>
            <textarea name="learnedFromEmail" defaultValue={p.learnedFromEmail} rows={4} disabled={!isAdmin} className="input resize-y leading-6" />
          </label>
        )}
        {isAdmin ? <SubmitButton>Save</SubmitButton> : <p className="text-sm text-muted">Only an admin can change the Company brain.</p>}
        {brand.key === "tpm" ? null : <p className="text-xs text-muted">Every company set up on this platform has its own brain; nothing is shared between companies.</p>}
      </form>
    </div>
  );
}
