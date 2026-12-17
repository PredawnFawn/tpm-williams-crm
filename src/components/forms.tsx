import type { Company, Contact, Deal } from "@/db/schema";
import type { OrgSettings } from "@/db/schema";
import { CURRENCIES } from "@/lib/format";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function DealFields({
  deal, settings, companies, contacts,
}: { deal?: Partial<Deal>; settings: OrgSettings; companies: Pick<Company, "id" | "name">[]; contacts: Pick<Contact, "id" | "firstName" | "lastName">[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Deal name"><input name="title" required defaultValue={deal?.title ?? ""} className="input" /></Field></div>
      <Field label="Stage">
        <select name="stage" defaultValue={deal?.stage ?? settings.stages[0].key} className="input">
          {settings.stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </Field>
      <Field label="Priority">
        <select name="priority" defaultValue={deal?.priority ?? "P2"} className="input">
          <option value="P1">P1 — likely this quarter</option><option value="P2">P2</option><option value="P3">P3</option>
        </select>
      </Field>
      <Field label="Value"><div className="flex gap-2"><input name="value" type="number" step="1" min="0" defaultValue={deal?.value ?? ""} className="input" /><select name="currency" defaultValue={deal?.currency ?? settings.currency} aria-label="Currency" className="input w-24 shrink-0">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</select></div></Field>
      <Field label="Probability %"><input name="probability" type="number" min="0" max="100" defaultValue={deal?.probability ?? ""} placeholder="From stage" className="input" /></Field>
      <Field label="Expected close"><input name="closeDate" type="date" defaultValue={deal?.closeDate ?? ""} className="input" /></Field>
      <Field label="Source"><input name="source" defaultValue={deal?.source ?? ""} placeholder="Referral, tender portal, website…" className="input" /></Field>
      <Field label="Company">
        <select name="companyId" defaultValue={deal?.companyId ?? ""} className="input">
          <option value="">—</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Main contact">
        <select name="contactId" defaultValue={deal?.contactId ?? ""} className="input">
          <option value="">—</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>{[c.firstName, c.lastName].filter(Boolean).join(" ")}</option>)}
        </select>
      </Field>
      <Field label="Region"><input name="region" defaultValue={deal?.region ?? ""} className="input" /></Field>
      <Field label="Lead quality">
        <select name="leadQuality" defaultValue={deal?.leadQuality ?? ""} className="input">
          <option value="">—</option><option value="strong">Strong</option><option value="medium">Medium</option><option value="weak">Weak</option><option value="junk">Likely junk</option>
        </select>
      </Field>
      <div className="sm:col-span-2"><Field label="Next step"><input name="nextStep" defaultValue={deal?.nextStep ?? ""} className="input" /></Field></div>
      <Field label="Next step date"><input name="nextStepDate" type="date" defaultValue={deal?.nextStepDate ?? ""} className="input" /></Field>
      <Field label="Partner (if via a partner)"><input name="partnerName" defaultValue={deal?.partnerName ?? ""} className="input" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="viaPartner" defaultChecked={deal?.viaPartner ?? false} /> Via a partner</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="inProcurement" defaultChecked={deal?.inProcurement ?? false} /> In procurement</label>
      <div className="sm:col-span-2"><Field label="Lost reason (if lost)"><input name="lostReason" defaultValue={deal?.lostReason ?? ""} className="input" /></Field></div>
    </div>
  );
}
