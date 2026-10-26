import { requirePermission } from "@/server/session";
import { listBills, listStudents, listWorkers } from "@/server/flow";
import { PageHeader } from "@/components/ui/primitives";
import { AddHub, type AddKind } from "@/components/add-hub";
import { formatMoney, toDecimalString } from "@/lib/money";

export const metadata = { title: "Add" };

const KINDS: AddKind[] = ["lesson", "paid", "worker", "bill", "expense", "income", "in", "out"];

export default async function AddPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const ctx = await requirePermission("finance.manage");
  const sp = await searchParams;
  const [students, workers, bills] = await Promise.all([listStudents(ctx, { status: "active" }), listWorkers(ctx), listBills(ctx)]);
  const initial = KINDS.includes(sp.type as AddKind) ? (sp.type as AddKind) : null;

  return (
    <>
      <PageHeader title="Add" description="One place to enter everything. Choose what happened." />
      <AddHub
        initial={initial}
        students={students.map((s) => {
          const c = s.currency.trim();
          return {
            id: s.id,
            name: s.name,
            amount: toDecimalString(s.lessonPriceMinor, c),
            owes: s.balanceMinor > 0 ? toDecimalString(s.balanceMinor, c) : "",
            hint: s.balanceMinor > 0 ? `owes ${formatMoney(s.balanceMinor, c)}` : s.balanceMinor < 0 ? `paid ahead ${formatMoney(-s.balanceMinor, c)}` : "",
          };
        })}
        workers={workers
          .filter((w) => w.status === "active")
          .map((w) => {
            const c = w.currency.trim();
            return {
              id: w.id,
              name: w.name,
              amount: toDecimalString(w.dueThisMonthMinor || w.monthlySalaryMinor, c),
              hint: w.dueThisMonthMinor > 0 ? `${formatMoney(w.dueThisMonthMinor, c)} left this month` : "paid this month",
            };
          })}
        bills={bills
          .filter((b) => b.status === "active")
          .map((b) => {
            const c = b.currency.trim();
            return {
              id: b.id,
              name: b.name,
              amount: toDecimalString(b.dueThisMonthMinor || b.amountMinor, c),
              hint: b.dueThisMonthMinor > 0 ? `${formatMoney(b.dueThisMonthMinor, c)} left this month` : "paid this month",
            };
          })}
        teachers={workers.filter((w) => w.status === "active").map((w) => ({ id: w.id, name: w.name }))}
      />
    </>
  );
}
