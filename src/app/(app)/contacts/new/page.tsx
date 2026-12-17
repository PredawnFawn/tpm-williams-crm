import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { ContactFields } from "@/components/entity-fields";
import { createContact } from "../../actions";

export const metadata = { title: "New contact" };

export default async function NewContactPage() {
  const user = await requireUser();
  const companies = await db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name));
  return (
    <div className="max-w-3xl">
      <PageHeader title="New contact" />
      <form action={createContact} className="card space-y-6 p-6">
        <ContactFields companies={companies} />
        <button className="btn-primary">Create contact</button>
      </form>
    </div>
  );
}
