import { PiggyBank } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listOwnerMoney } from "@/server/flow";
import { Badge, Card, EmptyState, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { OwnerMoneyButton, RemoveOwnerMoneyButton } from "@/components/flow";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/time";

export const metadata = { title: "My own money" };

export default async function OwnerMoneyPage() {
  const ctx = await requirePermission("finance.view");
  const { rows, putInMinor, tookOutMinor } = await listOwnerMoney(ctx);
  const cur = ctx.business.defaultCurrency;
  const df = ctx.business.dateFormat;
  const net = putInMinor - tookOutMinor;

  return (
    <>
      <PageHeader
        title="My own money"
        description="Money you put into the business from your pocket, and money you took out for yourself. Kept apart from income and expenses."
        actions={
          <>
            <OwnerMoneyButton direction="out" />
            <OwnerMoneyButton direction="in" variant="primary" />
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="I put in (all time)" value={formatMoney(putInMinor, cur)} />
        <Stat label="I took out (all time)" value={formatMoney(tookOutMinor, cur)} />
        <Stat
          label={net >= 0 ? "The business owes me" : "I took more than I put in"}
          value={formatMoney(Math.abs(net), cur)}
          tone={net < 0 ? "warning" : undefined}
        />
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<PiggyBank />}
            title="Nothing recorded yet"
            description="When you pay for something from your own pocket (rent, salaries, equipment), record it here."
            action={<OwnerMoneyButton direction="in" variant="primary" />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>What</Th>
                <Th align="end">Amount</Th>
                <Th align="end"> </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-ink-2">{formatDate(r.happenedOn, df)}</Td>
                  <Td>
                    {r.direction === "in" ? <Badge tone="accent">Put in</Badge> : <Badge tone="warning">Took out</Badge>}
                    {r.note && <span className="ms-2">{r.note}</span>}
                  </Td>
                  <Td align="end" className="tabular font-medium">
                    {r.direction === "in" ? "+" : "−"}
                    {formatMoney(r.amountMinor, r.currency.trim())}
                  </Td>
                  <Td align="end">
                    <RemoveOwnerMoneyButton id={r.id} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
