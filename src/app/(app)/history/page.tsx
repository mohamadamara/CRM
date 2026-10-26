import { ArrowLeftRight } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listHistory, monthStart } from "@/server/flow";
import { Card, EmptyState, LinkButton, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { FilterBar, Tabs } from "@/components/ui/navigation";
import { MonthSwitcher } from "@/components/month-switcher";
import { RemoveHistoryButton } from "@/components/flow";
import { formatMoney, paymentMethodLabel } from "@/lib/money";
import { formatDate, monthLabel } from "@/lib/time";
import { cn } from "@/lib/cn";

export const metadata = { title: "History" };

type SP = { month?: string; show?: string; q?: string };

export default async function HistoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const h = await listHistory(ctx, sp);
  const cur = ctx.business.defaultCurrency;
  const df = ctx.business.dateFormat;
  const ym = h.month.slice(0, 7);
  const label = monthLabel(h.month);
  const tab = (show: string) => `/history?month=${ym}${show === "all" ? "" : `&show=${show}`}`;
  const t = h.totals;

  return (
    <>
      <PageHeader
        title="History"
        description="Every shekel that came in or went out, in one list."
        actions={
          <>
            <MonthSwitcher base="/history" month={h.month} current={monthStart(ctx)} />
            <LinkButton href="/add" variant="primary" size="sm">
              + Add
            </LinkButton>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Came in · ${label}`} value={formatMoney(t.inMinor, cur)} />
        <Stat label={`Went out · ${label}`} value={formatMoney(t.outMinor, cur)} />
        <Stat label="Profit" value={formatMoney(t.inMinor - t.outMinor, cur)} tone={t.inMinor - t.outMinor < 0 ? "danger" : undefined} />
        <Stat label="My own money (in − out)" value={formatMoney(t.ownerInMinor - t.ownerOutMinor, cur)} />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            { href: tab("all"), label: "All", active: h.show === "all" },
            { href: tab("in"), label: "Came in", active: h.show === "in" },
            { href: tab("out"), label: "Went out", active: h.show === "out" },
            { href: tab("owner"), label: "My own money", active: h.show === "owner" },
          ]}
        />
        <FilterBar action="/history" q={sp.q} placeholder="Search name or note" hidden={{ month: ym, show: h.show === "all" ? undefined : h.show }} />
      </div>
      <Card>
        {h.rows.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight />}
            title="Nothing here"
            description={sp.q ? "Nothing matches your search." : `Nothing recorded for ${label} yet.`}
            action={
              <LinkButton href="/add" variant="primary" size="sm">
                + Add
              </LinkButton>
            }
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
              {h.rows.map((r) => {
                const plus = r.direction === "in";
                return (
                  <tr key={r.source + r.id} className="hover:bg-subtle/50">
                    <Td className="whitespace-nowrap text-ink-2">{formatDate(r.happenedOn, df)}</Td>
                    <Td>
                      <span className="font-medium">{r.title}</span>
                      <span className="block text-xs text-ink-3">
                        {[r.source === "owner" ? "My own money" : r.detail, r.source === "owner" ? r.detail : null, r.paymentMethod && paymentMethodLabel(r.paymentMethod)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Td>
                    <Td
                      align="end"
                      className={cn("tabular font-semibold whitespace-nowrap", r.source === "owner" ? "text-ink-2" : plus ? "text-success" : "text-ink")}
                    >
                      {plus ? "+" : "−"}
                      {formatMoney(r.amountMinor, r.currency.trim())}
                    </Td>
                    <Td align="end">
                      <RemoveHistoryButton source={r.source} id={r.id} />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
