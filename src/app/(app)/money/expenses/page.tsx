import Link from "next/link";
import { Download, Paperclip, Receipt } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listExpenses } from "@/server/finance";
import { Badge, Card, EmptyState, LinkButton, Table, Td, Th } from "@/components/ui/primitives";
import { FilterSelect, Pagination, hrefWith } from "@/components/ui/navigation";
import { QuickActionButton } from "@/components/quick-action";
import { DateRangeFilter } from "@/components/date-range-filter";
import { EXPENSE_CATEGORIES } from "@/lib/categories";
import { ExpenseRowActions } from "../ledger-ui";
import { formatMoney, paymentMethodLabel, toDecimalString } from "@/lib/money";
import { formatDate, isValidDate } from "@/lib/time";
import { pageOf } from "@/server/types";

export const metadata = { title: "Expenses" };

type SP = { q?: string; from?: string; to?: string; category?: string; page?: string; archived?: string };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const from = sp.from && isValidDate(sp.from) ? sp.from : undefined;
  const to = sp.to && isValidDate(sp.to) ? sp.to : undefined;
  const params = { q: sp.q, from, to, category: sp.category, archived: sp.archived };
  const res = await listExpenses(ctx, { q: sp.q, from, to, category: sp.category, includeArchived: sp.archived === "1", page: pageOf(sp.page) });
  const df = ctx.business.dateFormat;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Expenses</h1>
          <p className="text-sm text-ink-2">What the business spent, with receipts.</p>
        </div>
        <div className="flex gap-2">
          <LinkButton href={hrefWith("/api/export/expenses", params, {})} prefetch={false} size="sm" variant="ghost">
            <Download className="h-4 w-4" /> Export
          </LinkButton>
          <QuickActionButton kind="expense" variant="primary" size="sm">
            Record expense
          </QuickActionButton>
        </div>
      </div>
      <div className="mb-4">
        <DateRangeFilter action="/money/expenses" q={sp.q} from={from} to={to}>
          <FilterSelect name="category" value={sp.category} label="All categories" options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))} />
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
            icon={<Receipt />}
            title="No expenses recorded"
            description={sp.q || from || to || sp.category ? "Nothing matches these filters." : "Record purchases, bills and other costs. Snap a photo of the receipt as you go."}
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
                      <Td className="whitespace-nowrap text-ink-2">{formatDate(r.spentOn, df)}</Td>
                      <Td>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{r.supplier || r.description || r.category}</span>
                          {r.receiptCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-xs text-ink-3" title="Receipt attached">
                              <Paperclip className="h-3 w-3" /> {r.receiptCount}
                            </span>
                          )}
                          {r.archivedAt && <Badge tone="warning">Archived{r.archiveReason ? `: ${r.archiveReason}` : ""}</Badge>}
                        </span>
                        <span className="block text-xs text-ink-3">
                          {r.category}
                          {r.supplier && r.description ? ` · ${r.description}` : ""}
                          {r.projectName && (
                            <>
                              {" · "}
                              <Link href={`/projects/${r.projectId}`} className="hover:underline">
                                {r.projectName}
                              </Link>
                            </>
                          )}
                        </span>
                      </Td>
                      <Td className="text-ink-2">{paymentMethodLabel(r.paymentMethod)}</Td>
                      <Td align="end" className="tabular font-medium whitespace-nowrap">
                        {formatMoney(r.amountMinor, cur)}
                      </Td>
                      <Td align="end">
                        {!r.archivedAt && (
                          <ExpenseRowActions
                            receipts={r.receiptCount}
                            initial={{
                              id: r.id,
                              amount: toDecimalString(r.amountMinor, cur),
                              currency: cur,
                              spentOn: r.spentOn,
                              category: r.category,
                              supplier: r.supplier,
                              description: r.description,
                              paymentMethod: r.paymentMethod,
                              project: r.projectId ? { id: r.projectId, label: r.projectName ?? "Job" } : null,
                            }}
                          />
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination base="/money/expenses" params={params} page={res.page} pageSize={res.pageSize} total={res.total} />
          </>
        )}
      </Card>
      <p className="mt-3 text-sm">
        <Link href={hrefWith("/money/expenses", params, { archived: sp.archived === "1" ? undefined : "1" })} className="text-accent hover:underline">
          {sp.archived === "1" ? "Hide archived records" : "Show archived records"}
        </Link>
      </p>
    </>
  );
}
