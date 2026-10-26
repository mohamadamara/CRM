import Link from "next/link";
import { Receipt, TrendingUp } from "lucide-react";
import { requirePermission } from "@/server/session";
import { monthlySummary } from "@/server/finance";
import { getDashboard } from "@/server/dashboard";
import { Card, CardHeader, EmptyState, InfoNote, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { QuickActionButton } from "@/components/quick-action";
import { formatMoney } from "@/lib/money";
import { addMonths, endOfMonth, monthLabel, startOfMonth, todayIn } from "@/lib/time";

export const metadata = { title: "Money" };

export default async function MoneyPage() {
  const ctx = await requirePermission("finance.view");
  const cur = ctx.business.defaultCurrency;
  const today = todayIn(ctx.business.timezone);
  const monthStart = startOfMonth(today);
  const sixMonthsAgo = addMonths(monthStart, -5);
  const [dash, months] = await Promise.all([getDashboard(ctx, { from: monthStart, to: endOfMonth(today) }), monthlySummary(ctx, sixMonthsAgo, endOfMonth(today))]);
  const f = dash.finance!;
  const sum = (list: { currency: string; amountMinor: number }[]) => list.find((m) => m.currency === cur)?.amountMinor ?? 0;
  const currencies = [...new Set(months.map((m) => m.currency.trim()))].sort((a, b) => (a === cur ? -1 : b === cur ? 1 : a.localeCompare(b)));

  return (
    <>
      <PageHeader
        title="Money"
        description="What came in, what went out, and what you're still owed."
        actions={
          <>
            <QuickActionButton kind="income" size="sm">
              <TrendingUp className="h-4 w-4" /> Record income
            </QuickActionButton>
            <QuickActionButton kind="expense" size="sm">
              <Receipt className="h-4 w-4" /> Record expense
            </QuickActionButton>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Money in this month" value={formatMoney(sum(f.revenue), cur)} href="/money/income" />
        <Stat label="Expenses this month" value={formatMoney(sum(f.expenses), cur)} href="/money/expenses" />
        <Stat label="Net this month" value={formatMoney(sum(f.revenue) - sum(f.expenses), cur)} tone={sum(f.revenue) - sum(f.expenses) < 0 ? "danger" : undefined} />
        <Stat
          label="Students owe you"
          value={formatMoney(sum(f.outstanding), cur)}
          hint="Lessons given but not paid yet"
          tone={sum(f.outstanding) > 0 ? "warning" : undefined}
          href="/students?owing=1"
        />
      </div>

      <Card className="mt-6">
        <CardHeader title="Last 6 months" description="Money received vs. money spent, by month" action={<Link href="/reports" className="text-sm font-medium text-accent hover:underline">Full reports</Link>} />
        {months.length === 0 ? (
          <EmptyState compact title="No income or expenses recorded yet" />
        ) : (
          currencies.map((c) => {
            const rows = months.filter((m) => m.currency.trim() === c);
            const totalIn = rows.reduce((a, r) => a + r.incomeMinor, 0);
            const totalOut = rows.reduce((a, r) => a + r.expenseMinor, 0);
            return (
              <Table key={c}>
                <thead>
                  <tr>
                    <Th>Month {currencies.length > 1 ? `(${c})` : ""}</Th>
                    <Th align="end">In</Th>
                    <Th align="end">Out</Th>
                    <Th align="end">Net</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.month}>
                      <Td>{monthLabel(r.month + "-01")}</Td>
                      <Td align="end" className="tabular">{formatMoney(r.incomeMinor, c)}</Td>
                      <Td align="end" className="tabular">{formatMoney(r.expenseMinor, c)}</Td>
                      <Td align="end" className={r.incomeMinor - r.expenseMinor < 0 ? "tabular font-medium text-danger" : "tabular font-medium"}>
                        {formatMoney(r.incomeMinor - r.expenseMinor, c)}
                      </Td>
                    </tr>
                  ))}
                  <tr className="bg-subtle/50 font-semibold">
                    <Td>Total</Td>
                    <Td align="end" className="tabular">{formatMoney(totalIn, c)}</Td>
                    <Td align="end" className="tabular">{formatMoney(totalOut, c)}</Td>
                    <Td align="end" className="tabular">{formatMoney(totalIn - totalOut, c)}</Td>
                  </tr>
                </tbody>
              </Table>
            );
          })
        )}
      </Card>

      <div className="mt-6">
        <InfoNote>
          How we count: <strong>money in</strong> is only money actually received (student payments and other income you record). Lessons count as
          income only once the student pays. Amounts in different currencies are never added together. This is a bookkeeping helper, not certified accounting or tax software.
        </InfoNote>
      </div>
    </>
  );
}
