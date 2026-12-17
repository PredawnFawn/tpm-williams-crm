import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { CompanyFields } from "@/components/entity-fields";
import { createCompany } from "../../actions";

export const metadata = { title: "New company" };

export default async function NewCompanyPage() {
  await requireUser();
  return (
    <div className="max-w-3xl">
      <PageHeader title="New company" />
      <form action={createCompany} className="card space-y-6 p-6">
        <CompanyFields />
        <button className="btn-primary">Create company</button>
      </form>
    </div>
  );
}
