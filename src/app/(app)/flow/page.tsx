import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { requirePermission } from "@/server/session";
import { getMoneyFlow } from "@/server/flow";
import { Card, CardHeader, EmptyState, InfoNote, LinkButton, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { MonthSwitcher } from "@/components/month-switcher";
import { PayButton } from "@/components/flow";
import { formatMoney, toDecimalString } from "@/lib/money";
import { monthLabel, todayIn } from "@/lib/time";
import { cn } from "@/lib/cn";

export const metadata = { title: "Home" };

export default async function MoneyFlowPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const f = await getMoneyFlow(ctx, sp.month);
  const cur = f.currency;
  const m = (minor: number) => formatMoney(minor, cur);
  const current = todayIn(ctx.business.timezone).slice(0, 8) + "01";
  const label = monthLabel(f.month);
  const ym = f.month.slice(0, 7);

  return (
    <>
      <PageHeader
        title="Home"
        description="Your money this month at a glance."
        actions={
          <>
            <MonthSwitcher base="/flow" month={f.month} current={current} />
            <LinkButton href="/add" variant="primary" size="sm">
              + Add
            </LinkButton>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Money in · ${label}`} value={m(f.in.totalMinor)} hint={`${m(f.in.studentsMinor)} from students`} href={`/history?month=${ym}&show=in`} />
        <Stat label={`Money out · ${label}`} value={m(f.out.totalMinor)} hint="Salaries, rent, bills, other" href={`/history?month=${ym}&show=out`} />
        <Stat
          label="Profit (in − out)"
          value={m(f.profitMinor)}
          tone={f.profitMinor < 0 ? "danger" : undefined}
          hint={f.profitMinor < 0 ? "You spent more than you earned" : "Not counting your own money"}
        />
        <Stat
          label="Cash in the business now"
          value={m(f.cashNowMinor)}
          tone={f.cashNowMinor < 0 ? "danger" : undefined}
          hint="All income − all expenses + your money in − out"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card id="to-pay">
          <CardHeader title={`Still to pay for ${label} · ${m(f.toPayTotalMinor)}`} description="Salaries and monthly bills not paid yet" />
          {f.toPay.length === 0 ? (
            <EmptyState
              compact
              icon={<CheckCircle2 />}
              title="Everything is paid"
              description={
                f.workers.length + f.bills.length === 0 ? (
                  <>
                    Add your <Link href="/workers" className="text-accent hover:underline">workers</Link> and{" "}
                    <Link href="/bills" className="text-accent hover:underline">rent & bills</Link> to see what you need to pay each month.
                  </>
                ) : (
                  "All salaries and bills for this month are paid."
                )
              }
            />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Who / what</Th>
                  <Th>Due</Th>
                  <Th align="end">Left to pay</Th>
                  <Th align="end"> </Th>
                </tr>
              </thead>
              <tbody>
                {f.toPay.map((t) => (
                  <tr key={t.kind + t.id}>
                    <Td>
                      <span className="font-medium">{t.name}</span>
                      <span className="block text-xs text-ink-3">{t.kind === "worker" ? `Worker · ${t.detail}` : t.detail}</span>
                    </Td>
                    <Td className="whitespace-nowrap text-ink-2">Day {t.dueDay}</Td>
                    <Td align="end" className="tabular font-medium">{m(t.dueMinor)}</Td>
                    <Td align="end">
                      <PayButton kind={t.kind} id={t.id} name={t.name} month={ym} amount={toDecimalString(t.dueMinor, cur)} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader title={`Students owe you · ${m(f.studentsOweMinor)}`} action={<Link href="/students" className="text-sm font-medium text-accent hover:underline">All students</Link>} />
          {f.studentsOwing.length === 0 ? (
            <EmptyState compact title="Nobody owes you money" />
          ) : (
            <ul className="divide-y divide-line">
              {f.studentsOwing.map((s) => (
                <li key={s.id}>
                  <Link href={`/students/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-subtle/50 sm:px-5">
                    <span className="truncate font-medium">{s.name}</span>
                    <span className="tabular font-medium text-warning">{m(s.balanceMinor)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Last 6 months" />
        <Table>
          <thead>
            <tr>
              <Th>Month</Th>
              <Th align="end">Money in</Th>
              <Th align="end">Money out</Th>
              <Th align="end">Profit</Th>
              <Th align="end">You put in</Th>
            </tr>
          </thead>
          <tbody>
            {f.months.map((r) => (
              <tr key={r.month} className={r.month === ym ? "bg-subtle/50" : undefined}>
                <Td>
                  <Link href={`/flow?month=${r.month}`} className="hover:underline">
                    {monthLabel(r.month + "-01")}
                  </Link>
                </Td>
                <Td align="end" className="tabular">{m(r.inMinor)}</Td>
                <Td align="end" className="tabular">{m(r.outMinor)}</Td>
                <Td align="end" className={cn("tabular font-medium", r.inMinor - r.outMinor < 0 && "text-danger")}>{m(r.inMinor - r.outMinor)}</Td>
                <Td align="end" className="tabular text-ink-2">{m(r.ownerInMinor)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="mt-6">
        <InfoNote>
          How we count: <strong>money in</strong> is money you actually received (student payments and other income). <strong>Money out</strong> is
          what you actually paid (salaries, rent, bills and other expenses). <strong>Your own money</strong> is kept apart, so profit shows how the
          business itself is doing. Only {cur} amounts are added up here.
        </InfoNote>
      </div>
    </>
  );
}
