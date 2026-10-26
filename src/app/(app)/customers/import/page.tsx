import { requirePermission } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import customers" };

export default async function ImportPage() {
  await requirePermission("customers.import");
  return (
    <>
      <PageHeader
        back={{ href: "/customers", label: "Customers" }}
        title="Import customers from a spreadsheet"
        description="Nothing is saved until you confirm. Rows with problems are never silently dropped."
      />
      <div className="max-w-5xl">
        <ImportWizard />
      </div>
    </>
  );
}
