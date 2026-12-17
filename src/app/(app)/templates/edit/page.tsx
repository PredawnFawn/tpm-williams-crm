import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { Field } from "@/components/forms";
import { SubmitButton } from "@/components/client-forms";
import { saveTemplate } from "../../actions";

export const metadata = { title: "Template" };

export default async function EditTemplatePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const user = await requireUser();
  const { id } = await searchParams;
  const tpl = id ? await db.query.templates.findFirst({ where: and(eq(schema.templates.id, id), eq(schema.templates.orgId, user.orgId)) }) : null;
  return (
    <div className="max-w-3xl">
      <PageHeader title={tpl ? "Edit template" : "New template"} subtitle="Placeholders: {{first_name}}, {{company}}, {{project}}, {{my_name}}." />
      <form action={saveTemplate} className="card space-y-4 p-6">
        {tpl && <input type="hidden" name="id" value={tpl.id} />}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name"><input name="name" required defaultValue={tpl?.name ?? ""} className="input" /></Field>
          <Field label="Category"><input name="category" required defaultValue={tpl?.category ?? ""} placeholder="First reply to an enquiry" className="input" /></Field>
          <Field label="Library">
            <select name="scope" defaultValue={tpl?.scope ?? "personal"} className="input">
              <option value="personal">Yours</option>
              {user.role === "admin" && <option value="team">Team</option>}
            </select>
          </Field>
        </div>
        <Field label="Subject"><input name="subject" required defaultValue={tpl?.subject ?? ""} className="input" /></Field>
        <Field label="Body"><textarea name="body" required defaultValue={tpl?.body ?? ""} className="input h-64" /></Field>
        <SubmitButton>Save template</SubmitButton>
      </form>
    </div>
  );
}
