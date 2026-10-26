import Link from "next/link";
import { Download, TrendingUp } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listIncome } from "@/server/finance";
import { Badge, Card, EmptyState, LinkButton, Table, Td, Th } from "@/components/ui/primitives";
import { FilterSelect, Pagination, hrefWith } from "@/components/ui/navigation";
import { QuickActionButton } from "@/components/quick-action";
import { DateRangeFilter } from "@/components/date-range-filter";
import { IncomeRowActions } from "../ledger-ui";
import { formatMoney, paymentMethodLabel, toDecimalString } from "@/lib/money";
import { formatDate, isValidDate } from "@/lib/time";
import { pageOf } from "@/server/types";

export const metadata = { title: "Income" };

type SP = { q?: string; from?: string; to?: string; category?: string; page?: string; archived?: string };

export default async function IncomePage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const from = sp.from && isValidDate(sp.from) ? sp.from : undefined;
  const to = sp.to && isValidDate(sp.to) ? sp.to : undefined;
  const params = { q: sp.q, from, to, category: sp.category, archived: sp.archived };
  const res = await listIncome(ctx, { q: sp.q, from, to, category: sp.category, includeArchived: sp.archived === "1", page: pageOf(sp.page) });
  const df = ctx.business.dateFormat;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Income</h1>
          <p className="text-sm text-ink-2">Money you actually received.</p>
        </div>
        <div className="flex gap-2">
          <LinkButton href={hrefWith("/api/export/income", params, {})} prefetch={false} size="sm" variant="ghost">
            <Download className="h-4 w-4" /> Export
          </LinkButton>
          <QuickActionButton kind="income" variant="primary" size="sm">
            Record income
          </QuickActionButton>
        </div>
      </div>
      <div className="mb-4">
        <DateRangeFilter action="/money/income" q={sp.q} from={from} to={to}>
          <FilterSelect
            name="category"
            value={sp.category}
            label="All categories"
            options={["Sales", "Services", "Invoice payment", "Deposit", "Other income"].map((c) => ({ value: c, label: c }))}
          />
        </DateRangeFilter>
      </div>
      {res.totals.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          <span className="text-ink-3">Total{from || to ? " for this period" : ""}:</span>
          {res.totals.map((t) => (
            <span key={t.currency} className="tabular font-semibold">
              {formatMoney(t.totalMinor, t.currency.trim())}
            </span>
          ))}
        </div>
      )}
      <Card>
        {res.rows.length === 0 ? (
          <EmptyState
            icon={<TrendingUp />}
            title="No income recorded"
            description={sp.q || from || to || sp.category ? "Nothing matches these filters." : "Record money you receive. Student payments appear here automatically."}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Details</Th>
                  <Th>Method</Th>
                  <Th align="end">Amount</Th>
                  <Th align="end"> </Th>
                </tr>
              </thead>
              <tbody>
                {res.rows.map((r) => {
                  const cur = r.currency.trim();
                  return (
                    <tr key={r.id} className={r.archivedAt ? "opacity-50" : "hover:bg-subtle/50"}>
                      <Td className="whitespace-nowrap text-ink-2">{formatDate(r.receivedOn, df)}</Td>
                      <Td>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{r.description || r.category}</span>
                          {r.invoiceNumber && <Badge tone="info">Invoice {r.invoiceNumber}</Badge>}
                          {r.archivedAt && <Badge tone="warning">Archived{r.archiveReason ? `: ${r.archiveReason}` : ""}</Badge>}
                        </span>
                        <span className="block text-xs text-ink-3">
                          {r.category}
                          {r.customerName && (
                            <>
                              {" · "}
                              <Link href={`/customers/${r.customerId}`} className="hover:underline">
                                {r.customerName}
                              </Link>
                            </>
                          )}
                          {r.reference ? ` · Ref ${r.reference}` : ""}
                        </span>
                      </Td>
                      <Td className="text-ink-2">{paymentMethodLabel(r.paymentMethod)}</Td>
                      <Td align="end" className="tabular font-medium whitespace-nowrap">
                        {formatMoney(r.amountMinor, cur)}
                      </Td>
                      <Td align="end">
                        {!r.archivedAt && (
                          <IncomeRowActions
                            invoiceId={r.invoiceId}
                            initial={{
                              id: r.id,
                              amount: toDecimalString(r.amountMinor, cur),
                              currency: cur,
                              receivedOn: r.receivedOn,
                              category: r.category,
                              customer: r.customerId ? { id: r.customerId, label: r.customerName ?? "Customer" } : null,
                              description: r.description,
                              paymentMethod: r.paymentMethod,
                              reference: r.reference,
                            }}
                          />
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination base="/money/income" params={params} page={res.page} pageSize={res.pageSize} total={res.total} />
          </>
        )}
      </Card>
      <p className="mt-3 text-sm">
        <Link href={hrefWith("/money/income", params, { archived: sp.archived === "1" ? undefined : "1" })} className="text-accent hover:underline">
          {sp.archived === "1" ? "Hide archived records" : "Show archived records"}
        </Link>
      </p>
    </>
  );
}
