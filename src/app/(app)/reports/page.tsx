import { Download } from "lucide-react";
import { requirePermission } from "@/server/session";
import { getReports } from "@/server/reports";
import { Card, CardHeader, EmptyState, LinkButton, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { Tabs, hrefWith } from "@/components/ui/navigation";
import { formatMoney } from "@/lib/money";
import { addMonths, endOfMonth, formatDate, isValidDate, monthLabel, startOfMonth, todayIn } from "@/lib/time";

export const metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const ctx = await requirePermission("reports.view");
  const sp = await searchParams;
  const today = todayIn(ctx.business.timezone);
  const presets: Record<string, [string, string]> = {
    month: [startOfMonth(today), endOfMonth(today)],
    last_month: [startOfMonth(addMonths(today, -1)), endOfMonth(addMonths(today, -1))],
    quarter: [startOfMonth(addMonths(today, -2)), endOfMonth(today)],
    year: [today.slice(0, 4) + "-01-01", today.slice(0, 4) + "-12-31"],
  };
  const custom = sp.range === "custom" && sp.from && sp.to && isValidDate(sp.from) && isValidDate(sp.to) && sp.from <= sp.to;
  const range = custom ? "custom" : (sp.range && presets[sp.range] ? sp.range : "month");
  const [from, to] = custom ? [sp.from!, sp.to!] : presets[range];
  const r = await getReports(ctx, from, to);
  const df = ctx.business.dateFormat;
  const cur = ctx.business.defaultCurrency;
  const exportParams = { from, to };

  const currencies = [...new Set((r.monthly ?? []).map((m) => m.currency.trim()))];
  const totalsFor = (c: string) => (r.monthly ?? []).filter((m) => m.currency.trim() === c).reduce((a, m) => ({ in: a.in + m.incomeMinor, out: a.out + m.expenseMinor }), { in: 0, out: 0 });

  return (
    <>
      <PageHeader
        title="Reports"
        description={`${formatDate(from, df)} – ${formatDate(to, df)}`}
        actions={
          <form action="/reports" className="flex items-center gap-1.5 text-sm">
            <input type="hidden" name="range" value="custom" />
            <input type="date" name="from" defaultValue={from} aria-label="From" className="h-9 rounded-lg border border-line-strong bg-surface px-2" />
            <span className="text-ink-3">–</span>
            <input type="date" name="to" defaultValue={to} aria-label="To" className="h-9 rounded-lg border border-line-strong bg-surface px-2" />
            <button className="h-9 rounded-lg border border-line-strong bg-surface px-3 font-medium hover:bg-subtle">Show</button>
          </form>
        }
      />
      <Tabs
        className="mb-6"
        items={[
          { href: "/reports?range=month", label: "This month", active: range === "month" },
          { href: "/reports?range=last_month", label: "Last month", active: range === "last_month" },
          { href: "/reports?range=quarter", label: "Last 3 months", active: range === "quarter" },
          { href: "/reports?range=year", label: "This year", active: range === "year" },
        ]}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {r.monthly && (
          <>
            <Stat label="Money in" value={formatMoney(totalsFor(cur).in, cur)} />
            <Stat label="Money out" value={formatMoney(totalsFor(cur).out, cur)} />
            <Stat label="Net" value={formatMoney(totalsFor(cur).in - totalsFor(cur).out, cur)} tone={totalsFor(cur).in - totalsFor(cur).out < 0 ? "danger" : undefined} />
          </>
        )}
        <Stat label="New customers" value={r.customers.newInPeriod} />
        <Stat label="Active customers" value={r.customers.active} />
        <Stat label="Leads" value={r.customers.leads} />
      </div>
      {currencies.filter((c) => c !== cur).length > 0 && (
        <p className="mt-2 text-xs text-ink-3">
          Other currencies (not converted):{" "}
          {currencies
            .filter((c) => c !== cur)
            .map((c) => `${c}: in ${formatMoney(totalsFor(c).in, c)}, out ${formatMoney(totalsFor(c).out, c)}`)
            .join(" · ")}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {r.monthly && (
          <Card>
            <CardHeader
              title="Income and expenses by month"
              action={
                <div className="flex gap-1">
                  <LinkButton href={hrefWith("/api/export/income", exportParams, {})} prefetch={false} size="sm" variant="ghost">
                    <Download className="h-4 w-4" /> Income
                  </LinkButton>
                  <LinkButton href={hrefWith("/api/export/expenses", exportParams, {})} prefetch={false} size="sm" variant="ghost">
                    <Download className="h-4 w-4" /> Expenses
                  </LinkButton>
                </div>
              }
            />
            {r.monthly.length === 0 ? (
              <EmptyState compact title="Nothing recorded in this period" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Month</Th>
                    <Th align="end">In</Th>
                    <Th align="end">Out</Th>
                    <Th align="end">Net</Th>
                  </tr>
                </thead>
                <tbody>
                  {r.monthly.map((m) => (
                    <tr key={m.month + m.currency}>
                      <Td>
                        {monthLabel(m.month + "-01")} {m.currency.trim() !== cur && <span className="text-xs text-ink-3">{m.currency}</span>}
                      </Td>
                      <Td align="end" className="tabular">{formatMoney(m.incomeMinor, m.currency.trim())}</Td>
                      <Td align="end" className="tabular">{formatMoney(m.expenseMinor, m.currency.trim())}</Td>
                      <Td align="end" className="tabular font-medium">{formatMoney(m.incomeMinor - m.expenseMinor, m.currency.trim())}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        )}

        {r.categories && (
          <Card>
            <CardHeader title="By category" />
            {r.categories.length === 0 ? (
              <EmptyState compact title="Nothing recorded in this period" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Category</Th>
                    <Th>Type</Th>
                    <Th align="end">Total</Th>
                  </tr>
                </thead>
                <tbody>
                  {r.categories.map((c) => (
                    <tr key={c.kind + c.category + c.currency}>
                      <Td>{c.category}</Td>
                      <Td className="text-ink-2">{c.kind === "income" ? "Money in" : "Money out"}</Td>
                      <Td align="end" className="tabular">{formatMoney(c.totalMinor, c.currency.trim())}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        )}

        {r.teamCompletion && (
          <Card className="lg:col-span-2">
            <CardHeader
              title="Team task completion"
              description="Completed in this period, currently open and overdue"
              action={
                <LinkButton href="/api/export/tasks?view=completed" prefetch={false} size="sm" variant="ghost">
                  <Download className="h-4 w-4" /> Completed tasks
                </LinkButton>
              }
            />
            <Table>
              <thead>
                <tr>
                  <Th>Team member</Th>
                  <Th align="end">Completed</Th>
                  <Th align="end">On time</Th>
                  <Th align="end">Open</Th>
                  <Th align="end">Overdue</Th>
                </tr>
              </thead>
              <tbody>
                {r.teamCompletion.map((t) => (
                  <tr key={t.userId}>
                    <Td>{t.name}</Td>
                    <Td align="end" className="tabular">{t.completed}</Td>
                    <Td align="end" className="tabular text-ink-2">{t.onTimeRate === null ? "—" : `${t.onTimeRate}%`}</Td>
                    <Td align="end" className="tabular">{t.open}</Td>
                    <Td align="end" className={t.overdue ? "tabular font-medium text-danger" : "tabular text-ink-3"}>{t.overdue}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        )}
      </div>

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold">Export everything to Excel</h2>
        <p className="mt-1 text-sm text-ink-2">CSV files open directly in Excel, Google Sheets and Numbers.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton href="/api/export/customers" prefetch={false} size="sm">
            <Download className="h-4 w-4" /> Customers
          </LinkButton>
          <LinkButton href="/api/export/tasks?view=all" prefetch={false} size="sm">
            <Download className="h-4 w-4" /> Open tasks
          </LinkButton>
          {r.monthly && (
            <>
              <LinkButton href={hrefWith("/api/export/income", exportParams, {})} prefetch={false} size="sm">
                <Download className="h-4 w-4" /> Income (period)
              </LinkButton>
              <LinkButton href={hrefWith("/api/export/expenses", exportParams, {})} prefetch={false} size="sm">
                <Download className="h-4 w-4" /> Expenses (period)
              </LinkButton>
            </>
          )}
        </div>
      </Card>
    </>
  );
}
