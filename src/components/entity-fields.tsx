import type { Company, Contact } from "@/db/schema";
import { Field } from "./forms";

export function ContactFields({ contact, companies }: { contact?: Partial<Contact>; companies: Pick<Company, "id" | "name">[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="First name"><input name="firstName" required defaultValue={contact?.firstName ?? ""} className="input" /></Field>
      <Field label="Last name"><input name="lastName" defaultValue={contact?.lastName ?? ""} className="input" /></Field>
      <Field label="Job title"><input name="jobTitle" defaultValue={contact?.jobTitle ?? ""} className="input" /></Field>
      <Field label="Company">
        <select name="companyId" defaultValue={contact?.companyId ?? ""} className="input">
          <option value="">—</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Email"><input name="email" type="email" defaultValue={contact?.email ?? ""} className="input" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={contact?.phone ?? ""} className="input" /></Field>
      <Field label="Country"><input name="country" defaultValue={contact?.country ?? ""} className="input" /></Field>
      <Field label="Next step date"><input name="nextStepDate" type="date" defaultValue={contact?.nextStepDate ?? ""} className="input" /></Field>
      <div className="sm:col-span-2"><Field label="Next step"><input name="nextStep" defaultValue={contact?.nextStep ?? ""} className="input" /></Field></div>
    </div>
  );
}

export function CompanyFields({ company }: { company?: Partial<Company> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Company name"><input name="name" required defaultValue={company?.name ?? ""} className="input" /></Field>
      <Field label="Website domain"><input name="domain" defaultValue={company?.domain ?? ""} placeholder="example.com" className="input" /></Field>
      <Field label="Country"><input name="country" defaultValue={company?.country ?? ""} className="input" /></Field>
      <Field label="Industry"><input name="industry" defaultValue={company?.industry ?? ""} className="input" /></Field>
      <Field label="Company type"><input name="companyType" defaultValue={company?.companyType ?? ""} placeholder="Developer, contractor, government, partner…" className="input" /></Field>
      <div className="sm:col-span-2"><Field label="Notes"><textarea name="notes" defaultValue={company?.notes ?? ""} className="input h-24" /></Field></div>
    </div>
  );
}
