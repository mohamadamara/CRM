import { HardHat } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listWorkers, monthStart } from "@/server/flow";
import { Badge, Card, EmptyState, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { MonthSwitcher } from "@/components/month-switcher";
import { AddWorkerButton, PayButton, WorkerRowMenu } from "@/components/flow";
import { formatMoney, toDecimalString } from "@/lib/money";
import { endOfMonth, formatDate, monthLabel } from "@/lib/time";

export const metadata = { title: "Workers" };

export default async function WorkersPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const month = monthStart(ctx, sp.month);
  const current = monthStart(ctx);
  const workers = await listWorkers(ctx, month);
  const cur = ctx.business.defaultCurrency;
  const df = ctx.business.dateFormat;
  const active = workers.filter((w) => w.status === "active");
  const salaries = active.reduce((a, w) => a + w.monthlySalaryMinor, 0);
  const paid = workers.reduce((a, w) => a + w.paidThisMonthMinor, 0);
  const left = workers.reduce((a, w) => a + w.dueThisMonthMinor, 0);
  const label = monthLabel(month);

  return (
    <>
      <PageHeader
        title="Workers"
        description="Each worker has a monthly salary. See who you already paid and who you still need to pay."
        actions={
          <>
            <MonthSwitcher base="/workers" month={month} current={current} />
            <AddWorkerButton />
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Monthly salaries" value={formatMoney(salaries, cur)} hint={`${active.length} working`} />
        <Stat label={`Paid · ${label}`} value={formatMoney(paid, cur)} />
        <Stat label={`Still to pay · ${label}`} value={formatMoney(left, cur)} tone={left > 0 ? "warning" : undefined} />
      </div>
      <Card>
        {workers.length === 0 ? (
          <EmptyState icon={<HardHat />} title="No workers yet" description="Add the people you pay a monthly salary to." action={<AddWorkerButton />} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Worker</Th>
                <Th align="end">Salary</Th>
                <Th align="end">Paid · {label}</Th>
                <Th align="end">Left to pay</Th>
                <Th align="end"> </Th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => {
                const c = w.currency.trim();
                const notStarted = w.startDate > endOfMonth(month);
                return (
                  <tr key={w.id} className={w.status === "inactive" ? "opacity-60" : "hover:bg-subtle/50"}>
                    <Td>
                      <span className="font-medium">{w.name}</span>
                      {w.status === "inactive" && <Badge className="ms-2">Left</Badge>}
                      <span className="block text-xs text-ink-3">
                        {[w.jobTitle, w.phone, `pay day ${w.payDay}`, `since ${formatDate(w.startDate, df)}`].filter(Boolean).join(" · ")}
                      </span>
                    </Td>
                    <Td align="end" className="tabular">{formatMoney(w.monthlySalaryMinor, c)}</Td>
                    <Td align="end" className="tabular">{formatMoney(w.paidThisMonthMinor, c)}</Td>
                    <Td align="end" className="whitespace-nowrap">
                      {w.dueThisMonthMinor > 0 ? (
                        <span className="tabular font-semibold text-warning">{formatMoney(w.dueThisMonthMinor, c)}</span>
                      ) : w.status === "active" && !notStarted ? (
                        <Badge tone="success">Paid</Badge>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </Td>
                    <Td align="end">
                      <span className="flex items-center justify-end gap-1">
                        <PayButton
                          kind="worker"
                          id={w.id}
                          name={w.name}
                          month={month.slice(0, 7)}
                          amount={toDecimalString(w.dueThisMonthMinor || w.monthlySalaryMinor, c)}
                          variant={w.dueThisMonthMinor > 0 ? "primary" : "ghost"}
                        />
                        <WorkerRowMenu
                          initial={{
                            id: w.id,
                            name: w.name,
                            phone: w.phone,
                            jobTitle: w.jobTitle,
                            salary: toDecimalString(w.monthlySalaryMinor, c),
                            payDay: w.payDay,
                            startDate: w.startDate,
                            notes: w.notes,
                            status: w.status,
                          }}
                        />
                      </span>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="mt-3 text-sm text-ink-3">Salary payments are saved as expenses (category “Salaries”), so they show up in Money and Reports too.</p>
    </>
  );
}
