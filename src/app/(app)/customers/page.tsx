import Link from "next/link";
import { Download, Upload, Users } from "lucide-react";
import { requireCtx } from "@/server/session";
import { listCustomers, listCustomerTags } from "@/server/customers";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { FilterBar, FilterSelect, Pagination, Tabs, hrefWith } from "@/components/ui/navigation";
import { QuickActionButton } from "@/components/quick-action";
import { StatusBadge } from "@/components/status";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { timeAgo } from "@/lib/time";
import { pageOf } from "@/server/types";

export const metadata = { title: "Customers" };

type SP = { q?: string; status?: string; tag?: string; sort?: string; page?: string; archived?: string };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const archived = sp.archived === "1";
  const params = { q: sp.q, status: sp.status, tag: sp.tag, sort: sp.sort, archived: sp.archived };
  const [result, tags] = await Promise.all([
    listCustomers(ctx, { q: sp.q, status: sp.status, tag: sp.tag, sort: sp.sort, archived, page: pageOf(sp.page) }),
    listCustomerTags(ctx),
  ]);
  const manage = can(ctx, "customers.manage");
  const finance = can(ctx, "finance.view");
  const filtered = !!(sp.q || sp.status || sp.tag);

  return (
    <>
      <PageHeader
        title="Customers"
        description={manage ? "Everyone you work with, in one list." : "Customers you're working with."}
        actions={
          <>
            {can(ctx, "customers.import") && (
              <LinkButton href="/customers/import" size="sm" variant="ghost">
                <Upload className="h-4 w-4" /> Import
              </LinkButton>
            )}
            <LinkButton href={hrefWith("/api/export/customers", params, {})} prefetch={false} size="sm" variant="ghost">
              <Download className="h-4 w-4" /> Export
            </LinkButton>
            {manage && (
              <QuickActionButton kind="customer" variant="primary" size="sm">
                Add customer
              </QuickActionButton>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3">
        {manage && (
          <Tabs
            items={[
              { href: hrefWith("/customers", { ...params, page: undefined, archived: undefined }, { status: undefined }), label: "All", active: !archived && !sp.status },
              { href: hrefWith("/customers", { ...params, archived: undefined, page: undefined }, { status: "active" }), label: "Active", active: !archived && sp.status === "active" },
              { href: hrefWith("/customers", { ...params, archived: undefined, page: undefined }, { status: "lead" }), label: "Leads", active: !archived && sp.status === "lead" },
              { href: hrefWith("/customers", { ...params, archived: undefined, page: undefined }, { status: "inactive" }), label: "Inactive", active: !archived && sp.status === "inactive" },
              { href: hrefWith("/customers", { q: sp.q }, { archived: "1" }), label: "Archived", active: archived },
            ]}
          />
        )}
        <FilterBar action="/customers" q={sp.q} placeholder="Name, phone, email or company" hidden={{ status: sp.status, archived: sp.archived }}>
          {tags.length > 0 && <FilterSelect name="tag" value={sp.tag} label="Any tag" options={tags.map((t) => ({ value: t, label: t }))} />}
          <FilterSelect
            name="sort"
            value={sp.sort}
            label="Sort: name"
            options={[
              { value: "recent", label: "Sort: newest" },
              { value: "activity", label: "Sort: recent activity" },
            ]}
          />
        </FilterBar>
      </div>

      <Card>
        {result.rows.length === 0 ? (
          filtered || archived ? (
            <EmptyState icon={<Users />} title="No customers match" description="Try a different search or clear the filters." action={<LinkButton href="/customers">Clear filters</LinkButton>} />
          ) : (
            <EmptyState
              icon={<Users />}
              title="No customers yet"
              description={manage ? "Add your first customer, or bring your whole list over from Excel in a minute." : "Customers you're assigned work for will appear here."}
              action={
                manage ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <QuickActionButton kind="customer" variant="primary">
                      Add customer
                    </QuickActionButton>
                    <LinkButton href="/customers/import">
                      <Upload className="h-4 w-4" /> Import from Excel
                    </LinkButton>
                  </div>
                ) : undefined
              }
            />
          )
        ) : (
          <>
            {/* Mobile: cards */}
            <ul className="divide-y divide-line md:hidden">
              {result.rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/customers/${c.id}`} className="block px-4 py-3 hover:bg-subtle/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.name}</span>
                      <StatusBadge kind="customer" value={c.status} />
                    </div>
                    <p className="mt-0.5 truncate text-sm text-ink-3">{[c.phone, c.email, c.company].filter(Boolean).join(" · ") || "No contact details"}</p>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Desktop: table */}
            <Table className="hidden md:block">
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Contact</Th>
                  <Th>Status</Th>
                  <Th>Tags</Th>
                  <Th align="end">Open tasks</Th>
                  {finance && <Th align="end">Owes you</Th>}
                  <Th align="end">Last activity</Th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((c) => (
                  <tr key={c.id} className="hover:bg-subtle/50">
                    <Td>
                      <Link href={`/customers/${c.id}`} className="font-medium text-ink hover:text-accent hover:underline">
                        {c.name}
                      </Link>
                      {c.company && <span className="block text-xs text-ink-3">{c.company}</span>}
                    </Td>
                    <Td className="text-ink-2">
                      <span className="block">{c.phone ?? ""}</span>
                      <span className="block text-xs text-ink-3">{c.email ?? ""}</span>
                    </Td>
                    <Td>
                      <StatusBadge kind="customer" value={c.status} />
                    </Td>
                    <Td>
                      <div className="flex max-w-[200px] flex-wrap gap-1">
                        {c.tags.slice(0, 3).map((t) => (
                          <Badge key={t}>{t}</Badge>
                        ))}
                        {c.tags.length > 3 && <span className="text-xs text-ink-3">+{c.tags.length - 3}</span>}
                      </div>
                    </Td>
                    <Td align="end" className="tabular text-ink-2">
                      {c.openTasks || ""}
                    </Td>
                    {finance && (
                      <Td align="end" className="tabular">
                        {c.balanceMinor ? <span className="font-medium text-warning">{formatMoney(c.balanceMinor, ctx.business.defaultCurrency)}</span> : ""}
                      </Td>
                    )}
                    <Td align="end" className="text-xs whitespace-nowrap text-ink-3">
                      {timeAgo(c.lastActivityAt)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination base="/customers" params={params} page={result.page} pageSize={result.pageSize} total={result.total} />
          </>
        )}
      </Card>
    </>
  );
}
