import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { settingsOf } from "@/lib/queries";
import { visible } from "@/lib/scope";
import { PageHeader } from "@/components/ui";
import { DealFields } from "@/components/forms";
import { createDeal } from "../../actions";

export const metadata = { title: "New deal" };

export default async function NewDealPage() {
  const user = await requireUser();
  const [companies, contacts] = await Promise.all([
    db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.orgId, user.orgId)).orderBy(asc(schema.companies.name)),
    db.select({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName }).from(schema.contacts).where(visible(user, schema.contacts.orgId, schema.contacts.ownerId)).orderBy(asc(schema.contacts.firstName)),
  ]);
  return (
    <div className="max-w-3xl">
      <PageHeader title="New deal" subtitle="Or just tell the AI below: “New enquiry from RTA for cost consultancy on the metro extension, about $250k.”" />
      <form action={createDeal} className="card space-y-6 p-6">
        <DealFields settings={settingsOf(user)} companies={companies} contacts={contacts} />
        <button className="btn-primary">Create deal</button>
      </form>
    </div>
  );
}
