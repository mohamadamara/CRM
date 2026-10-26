import { Card, PageHeader } from "@/components/ui/primitives";
import { CreateBusinessForm } from "@/components/auth/auth-forms";

export const metadata = { title: "New business" };

export default function NewBusinessPage() {
  return (
    <>
      <PageHeader back={{ href: "/settings", label: "Settings" }} title="Create another business" description="Each business has its own customers, team, money and settings." />
      <Card className="max-w-md p-5">
        <CreateBusinessForm />
      </Card>
    </>
  );
}
