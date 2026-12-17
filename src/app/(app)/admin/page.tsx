import { asc, desc, eq } from "drizzle-orm";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/session";
import { withDefaults } from "@/lib/settings";
import { microsoftConfigured } from "@/lib/microsoft";
import { CURRENCIES, relTime } from "@/lib/format";
import { PageHeader, Stat } from "@/components/ui";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { TokenForm } from "@/components/token-form";
import { inviteUser, revokeToken, saveGeneral, saveIntegrations, saveStages, setUserActive, setUserRole, syncUsersNow, testTeams } from "./actions";

export const metadata = { title: "Admin" };

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" /> : <CircleAlert size={16} className="mt-0.5 shrink-0 text-amber-300" />}
      <span>{children}</span>
    </li>
  );
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const admin = await requireAdmin();
  const { ok, error } = await searchParams;
  const org = admin.org;
  const s = withDefaults(org.settings);
  const [users, tokens, log, connected] = await Promise.all([
    db.select().from(schema.users).where(eq(schema.users.orgId, org.id)).orderBy(asc(schema.users.name)),
    db.select({ t: schema.apiTokens, userName: schema.users.name }).from(schema.apiTokens).innerJoin(schema.users, eq(schema.apiTokens.userId, schema.users.id)).where(eq(schema.apiTokens.orgId, org.id)).orderBy(desc(schema.apiTokens.createdAt)),
    db.select({ l: schema.auditLog, actor: schema.users.name }).from(schema.auditLog).leftJoin(schema.users, eq(schema.auditLog.actorId, schema.users.id)).where(eq(schema.auditLog.orgId, org.id)).orderBy(desc(schema.auditLog.createdAt)).limit(25),
    db.select({ userId: schema.msTokens.userId }).from(schema.msTokens),
  ]);
  const linked = new Set(connected.map((c) => c.userId));
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const INTEGRATIONS: { key: keyof typeof s.integrations; label: string; desc: string }[] = [
    { key: "outlookMail", label: "Outlook mail", desc: "Read mail in the CRM inbox, file client emails on deals, send approved drafts." },
    { key: "outlookCalendar", label: "Outlook calendar", desc: "Show today's meetings on Home." },
    { key: "outlookContacts", label: "Outlook contacts", desc: "Let people import their Outlook contacts." },
    { key: "teams", label: "Microsoft Teams", desc: "File meeting transcripts on deals; post the daily digest and alerts to a channel." },
    { key: "oneDrive", label: "OneDrive and SharePoint", desc: "Save proposals and contracts on deals as links, not attachments." },
  ];

  return (
    <div className="max-w-5xl">
      <PageHeader title="Admin" subtitle={`${org.name} · organization, people, integrations and AI`} />
      {ok && <p className="mb-4 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300" role="status">{ok}</p>}
      {error && <p className="mb-4 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error}</p>}

      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="People" value={users.length} />
        <Stat label="Active" value={users.filter((u) => u.active).length} />
        <Stat label="Signed in with Microsoft" value={users.filter((u) => linked.has(u.id)).length} />
        <Stat label="Admins" value={users.filter((u) => u.role === "admin").length} />
      </div>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">Microsoft 365 organization</h2>
        <p className="mt-1 text-sm text-muted">Connect once as a Microsoft 365 administrator. Every TPM Williams account is added, and nobody has to approve permissions one by one.</p>
        <ul className="mt-4 space-y-2">
          <Status ok={microsoftConfigured()}>App registration {microsoftConfigured() ? "is configured (MS_CLIENT_ID and MS_CLIENT_SECRET are set)." : "is missing: add MS_CLIENT_ID and MS_CLIENT_SECRET to the server settings. See the README."}</Status>
          <Status ok={Boolean(org.adminConsentAt)}>{org.adminConsentAt ? `Organization connected ${relTime(org.adminConsentAt)} (tenant ${org.tenantId}).` : "Organization not connected yet."}</Status>
          <Status ok={Boolean(org.lastUserSyncAt)}>{org.lastUserSyncAt ? `Accounts last synced ${relTime(org.lastUserSyncAt)}. They also sync every night.` : "Accounts have not been synced yet."}</Status>
          <Status ok={Boolean(process.env.ANTHROPIC_API_KEY)}>AI assistant {process.env.ANTHROPIC_API_KEY ? "is switched on." : "is off: add ANTHROPIC_API_KEY to the server settings."}</Status>
        </ul>
        <div className="mt-5 flex flex-wrap gap-3">
          <a href="/api/admin/consent" className="btn-primary">{org.adminConsentAt ? "Reconnect organization" : "Connect the whole organization"}</a>
          <form action={syncUsersNow}><SubmitButton className="btn">Sync all accounts now</SubmitButton></form>
        </div>
      </section>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">People and roles</h2>
        <p className="mt-1 text-sm text-muted">Members see their own deals and email. Managers see everyone&apos;s deals. Admins also manage this page.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead className="border-b border-border"><tr><th className="th">Person</th><th className="th">Department</th><th className="th">Microsoft</th><th className="th">Last sign-in</th><th className="th">Role</th><th className="th">Access</th></tr></thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-50"}>
                  <td className="td"><div className="font-medium">{u.name}</div><div className="text-muted">{u.email}</div></td>
                  <td className="td">{u.department ?? u.jobTitle ?? "—"}</td>
                  <td className="td">{linked.has(u.id) ? <span className="text-emerald-300">Connected</span> : <span className="text-muted">Not yet</span>}</td>
                  <td className="td">{u.lastLoginAt ? relTime(u.lastLoginAt) : "Never"}</td>
                  <td className="td">
                    <form action={setUserRole.bind(null, u.id)} className="flex gap-2">
                      <select name="role" defaultValue={u.role} aria-label={`Role for ${u.name}`} className="input w-32 py-1.5">
                        <option value="member">Member</option><option value="manager">Manager</option><option value="admin">Admin</option>
                      </select>
                      <SubmitButton className="btn-ghost">Save</SubmitButton>
                    </form>
                  </td>
                  <td className="td">
                    <form action={setUserActive.bind(null, u.id, !u.active)}><SubmitButton className="btn-ghost">{u.active ? "Switch off" : "Switch on"}</SubmitButton></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={inviteUser} className="mt-5 flex flex-wrap gap-2">
          <input name="name" placeholder="Name" aria-label="Name" className="input max-w-52" />
          <input name="email" type="email" required placeholder="name@tpmwilliams.com" aria-label="Email" className="input max-w-64" />
          <select name="role" className="input w-32" aria-label="Role"><option value="member">Member</option><option value="manager">Manager</option><option value="admin">Admin</option></select>
          <SubmitButton className="btn">Add person</SubmitButton>
        </form>
      </section>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">Integrations for everyone</h2>
        <form action={saveIntegrations} className="mt-4 space-y-4">
          {INTEGRATIONS.map((i) => (
            <label key={i.key} className="flex items-start gap-3">
              <input type="checkbox" name={i.key} defaultChecked={s.integrations[i.key]} className="mt-1 h-4 w-4 accent-rose-500" />
              <span><span className="font-medium">{i.label}</span><span className="block text-sm text-muted">{i.desc}</span></span>
            </label>
          ))}
          <Field label="Teams channel webhook (from a Teams Workflow “Post to a channel when a webhook request is received”)">
            <input name="teamsWebhookUrl" type="url" defaultValue={s.teamsWebhookUrl ?? ""} placeholder="https://…" className="input" />
          </Field>
          <div className="flex gap-3">
            <SubmitButton>Save integrations</SubmitButton>
            {s.teamsWebhookUrl && <button formAction={testTeams} className="btn">Send a test to Teams</button>}
          </div>
        </form>
      </section>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">Claude connection (MCP)</h2>
        <p className="mt-1 text-sm text-muted">Lets Claude, in the app or in Teams, read and update this CRM as the person who owns the token. Each person creates their own token; Claude then sees exactly what they can see.</p>
        <div className="mt-4"><TokenForm mcpUrl={`${appUrl}/api/mcp`} /></div>
        {tokens.length > 0 && (
          <ul className="mt-4 divide-y divide-border text-sm">
            {tokens.map(({ t, userName }) => (
              <li key={t.id} className="flex items-center justify-between py-2">
                <span>{t.name} <span className="text-muted">· {userName} · {t.lastUsedAt ? `used ${relTime(t.lastUsedAt)}` : "never used"}</span></span>
                <form action={revokeToken.bind(null, t.id)}><button className="btn-ghost text-red-300">Revoke</button></form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">General and AI</h2>
        <form action={saveGeneral} className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Organization name"><input name="name" defaultValue={org.name} className="input" /></Field>
          <Field label="Reporting currency for totals"><select name="currency" defaultValue={s.currency} className="input">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></Field>
          <Field label="A deal is stale after (days)"><input name="staleDays" type="number" min="1" max="365" defaultValue={s.staleDays} className="input" /></Field>
          <Field label="Autopilot hour (0–23, server time)"><input name="autopilotHour" type="number" min="0" max="23" defaultValue={s.autopilotHour} className="input" /></Field>
          <Field label="Claude model"><input name="aiModel" defaultValue={s.aiModel} className="input" /></Field>
          <div className="self-end"><SubmitButton>Save</SubmitButton></div>
        </form>
      </section>

      <section className="card mb-6 p-6">
        <h2 className="text-xl font-semibold">Deal stages</h2>
        <p className="mt-1 text-sm text-muted">In order, left to right on the board. Clear a name to remove a stage; its deals move to the first open stage.</p>
        <form action={saveStages} className="mt-4 space-y-2">
          {[...s.stages, { key: "", label: "", probability: 0, kind: "open" as const }, { key: "", label: "", probability: 0, kind: "open" as const }].map((st, i) => (
            <div key={i} className="grid grid-cols-[1fr_110px_120px] gap-2">
              <input type="hidden" name="key" value={st.key} />
              <input name="label" defaultValue={st.label} placeholder="Add a stage" aria-label="Stage name" className="input" />
              <input name="probability" type="number" min="0" max="100" defaultValue={st.probability} aria-label="Win probability %" className="input" />
              <select name="kind" defaultValue={st.kind} aria-label="Kind" className="input"><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select>
            </div>
          ))}
          <SubmitButton>Save stages</SubmitButton>
        </form>
      </section>

      <section className="card p-6">
        <h2 className="text-xl font-semibold">Audit log</h2>
        <ul className="mt-3 divide-y divide-border text-sm">
          {log.map(({ l, actor }) => (
            <li key={l.id} className="flex justify-between gap-4 py-2">
              <span><span className="font-medium">{l.action}</span>{l.detail && <span className="text-muted"> · {l.detail}</span>}</span>
              <span className="shrink-0 text-muted">{actor ?? "System"} · {relTime(l.createdAt)}</span>
            </li>
          ))}
          {log.length === 0 && <li className="py-2 text-muted">Nothing yet.</li>}
        </ul>
      </section>
    </div>
  );
}
