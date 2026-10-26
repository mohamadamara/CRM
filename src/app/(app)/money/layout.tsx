import { redirect } from "next/navigation";
import { requireCtx } from "@/server/session";
import { can } from "@/lib/permissions";
import { MoneyTabs } from "./money-tabs";

export default async function MoneyLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  if (!can(ctx, "finance.view")) redirect("/overview");
  return (
    <>
      <MoneyTabs />
      {children}
    </>
  );
}
