import { Building } from "lucide-react";
import { requirePermission } from "@/server/session";
import { BILL_CATEGORIES, listBills, monthStart } from "@/server/flow";
import { Badge, Card, EmptyState, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { MonthSwitcher } from "@/components/month-switcher";
import { AddBillButton, BillRowMenu, PayButton } from "@/components/flow";
import { formatMoney, toDecimalString } from "@/lib/money";
import { monthLabel } from "@/lib/time";

export const metadata = { title: "Rent & bills" };

export default async function BillsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const month = monthStart(ctx, sp.month);
  const current = monthStart(ctx);
  const bills = await listBills(ctx, month);
  const cur = ctx.business.defaultCurrency;
  const active = bills.filter((b) => b.status === "active");
  const monthly = active.reduce((a, b) => a + b.amountMinor, 0);
  const paid = bills.reduce((a, b) => a + b.paidThisMonthMinor, 0);
  const left = bills.reduce((a, b) => a + b.dueThisMonthMinor, 0);
  const label = monthLabel(month);

  return (
    <>
      <PageHeader
        title="Rent & bills"
        description="Fixed costs you pay every month: rent, electricity, water, internet… Tick them off as you pay."
        actions={
          <>
            <MonthSwitcher base="/bills" month={month} current={current} />
            <AddBillButton categories={BILL_CATEGORIES} />
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Every month" value={formatMoney(monthly, cur)} hint={`${active.length} bill${active.length === 1 ? "" : "s"}`} />
        <Stat label={`Paid · ${label}`} value={formatMoney(paid, cur)} />
        <Stat label={`Still to pay · ${label}`} value={formatMoney(left, cur)} tone={left > 0 ? "warning" : undefined} />
      </div>
      <Card>
        {bills.length === 0 ? (
          <EmptyState
            icon={<Building />}
            title="No monthly bills yet"
            description="Add your rent and other fixed bills once — every month you'll see which are paid."
            action={<AddBillButton categories={BILL_CATEGORIES} />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Bill</Th>
                <Th>Due</Th>
                <Th align="end">Every month</Th>
                <Th align="end">Paid · {label}</Th>
                <Th align="end">Left</Th>
                <Th align="end"> </Th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const c = b.currency.trim();
                return (
                  <tr key={b.id} className={b.status === "inactive" ? "opacity-60" : "hover:bg-subtle/50"}>
                    <Td>
                      <span className="font-medium">{b.name}</span>
                      {b.status === "inactive" && <Badge className="ms-2">Stopped</Badge>}
                      <span className="block text-xs text-ink-3">{b.category}</span>
                    </Td>
                    <Td className="whitespace-nowrap text-ink-2">Day {b.dueDay}</Td>
                    <Td align="end" className="tabular">{formatMoney(b.amountMinor, c)}</Td>
                    <Td align="end" className="tabular">{formatMoney(b.paidThisMonthMinor, c)}</Td>
                    <Td align="end" className="whitespace-nowrap">
                      {b.dueThisMonthMinor > 0 ? (
                        <span className="tabular font-semibold text-warning">{formatMoney(b.dueThisMonthMinor, c)}</span>
                      ) : b.status === "active" ? (
                        <Badge tone="success">Paid</Badge>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </Td>
                    <Td align="end">
                      <span className="flex items-center justify-end gap-1">
                        <PayButton
                          kind="bill"
                          id={b.id}
                          name={b.name}
                          month={month.slice(0, 7)}
                          amount={toDecimalString(b.dueThisMonthMinor || b.amountMinor, c)}
                          variant={b.dueThisMonthMinor > 0 ? "primary" : "ghost"}
                        />
                        <BillRowMenu
                          categories={BILL_CATEGORIES}
                          initial={{ id: b.id, name: b.name, category: b.category, amount: toDecimalString(b.amountMinor, c), dueDay: b.dueDay, status: b.status }}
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
      <p className="mt-3 text-sm text-ink-3">Payments are saved as expenses, so they show up in Money and Reports too. One-off costs go in Money → Expenses.</p>
    </>
  );
}
