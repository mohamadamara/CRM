import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, AlertTriangle, CalendarDays, CheckCircle2, CheckSquare, Receipt, UserPlus } from "lucide-react";
import { requireCtx } from "@/server/session";
import { getDashboard, resolvePeriod, type Money } from "@/server/dashboard";
import { Card, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/navigation";
import { QuickActionButton } from "@/components/quick-action";
import { MoneyBars } from "@/components/charts";
import { StatusBadge } from "@/components/status";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { formatDate, formatTime, relativeDueLabel, timeAgo, localDateOf } from "@/lib/time";
import { cn } from "@/lib/cn";

export const metadata = { title: "Overview" };

function MoneyValue({ list, currency }: { list: Money[]; currency: string }) {
  const main = list.find((m) => m.currency === currency);
  const others = list.filter((m) => m.currency !== currency);
  return (
    <>
      {formatMoney(main?.amountMinor ?? 0, currency)}
      {others.length > 0 && (
        <span className="mt-0.5 block text-xs font-normal text-ink-3">+ {others.map((o) => formatMoney(o.amountMinor, o.currency)).join(", ")}</span>
      )}
    </>
  );
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; welcome?: string }>;
}) {
  const ctx = await requireCtx();
  // The money-flow page is the home page now; this older overview stays for members without money access.
  if (can(ctx, "finance.view")) redirect("/flow");
  const sp = await searchParams;
  const range = resolvePeriod(ctx, sp.period, sp.from, sp.to);
  const d = await getDashboard(ctx, range);
  const cur = ctx.business.defaultCurrency;
  const tz = ctx.business.timezone;
  const df = ctx.business.dateFormat;
  const firstName = ctx.userName.split(" ")[0];
  const net =
    d.finance &&
    (d.finance.revenue.find((m) => m.currency === cur)?.amountMinor ?? 0) - (d.finance.expenses.find((m) => m.currency === cur)?.amountMinor ?? 0);
  const periodLabel =
    range.period === "today" ? "today" : range.period === "week" ? "this week" : range.period === "month" ? "this month" : `${formatDate(range.from, df)} – ${formatDate(range.to, df)}`;

  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        description={`Here's what's happening at ${ctx.business.name}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(ctx, "customers.manage") && (
              <QuickActionButton kind="customer" size="sm">
                <UserPlus className="h-4 w-4" /> Customer
              </QuickActionButton>
            )}
            <QuickActionButton kind="task" size="sm">
              <CheckSquare className="h-4 w-4" /> Task
            </QuickActionButton>
            {can(ctx, "finance.manage") && (
              <>
                <QuickActionButton kind="expense" size="sm">
                  <Receipt className="h-4 w-4" /> Expense
                </QuickActionButton>
              </>
            )}
          </div>
        }
      />

      {sp.welcome && (
        <Card className="mb-6 border-[#cfe0d8] bg-accent-soft p-5">
          <p className="font-semibold text-accent-ink">Welcome to {ctx.business.name} 👋</p>
          <p className="mt-1 text-sm text-accent-ink/80">
            A good first step: {can(ctx, "customers.import") ? (
              <>
                <Link href="/customers/import" className="font-medium underline">import your customer list from Excel</Link>, then{" "}
              </>
            ) : null}
            add the tasks for this week. Everything you add shows up here.
          </p>
        </Card>
      )}

      {d.finance && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Tabs
            items={[
              { href: "/overview?period=today", label: "Today", active: range.period === "today" },
              { href: "/overview?period=week", label: "This week", active: range.period === "week" },
              { href: "/overview?period=month", label: "This month", active: range.period === "month" },
            ]}
          />
          <form className="flex w-full items-center gap-1.5 text-sm sm:w-auto" action="/overview">
            <input type="hidden" name="period" value="custom" />
            <label className="sr-only" htmlFor="from">From</label>
            <input id="from" type="date" name="from" defaultValue={range.from} className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2 text-[13px] sm:flex-none" />
            <span className="text-ink-3">–</span>
            <label className="sr-only" htmlFor="to">To</label>
            <input id="to" type="date" name="to" defaultValue={range.to} className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2 text-[13px] sm:flex-none" />
            <button className="h-8 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-subtle">Show</button>
          </form>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {d.finance ? (
          <>
            <Stat label={`Money in ${periodLabel}`} value={<MoneyValue list={d.finance.revenue} currency={cur} />} hint="Payments actually received" href="/money/income" />
            <Stat label={`Expenses ${periodLabel}`} value={<MoneyValue list={d.finance.expenses} currency={cur} />} href="/money/expenses" />
            <Stat
              label="Net (in − out)"
              value={formatMoney(net ?? 0, cur)}
              tone={(net ?? 0) < 0 ? "danger" : undefined}
              hint={`${cur} only`}
            />
            <Stat
              label="Students owe you"
              value={<MoneyValue list={d.finance.outstanding} currency={cur} />}
              tone={d.finance.outstanding.some((o) => o.amountMinor > 0) ? "warning" : undefined}
              hint="Lessons given but not paid yet"
              href="/students?owing=1"
            />
          </>
        ) : null}
        {d.activeCustomers !== null && <Stat label="Active customers" value={d.activeCustomers} href="/customers?status=active" />}
        <Stat label="Tasks due today" value={d.tasksDueToday} href="/tasks?view=today" />
        <Stat label="Overdue tasks" value={d.overdueTasks} tone={d.overdueTasks > 0 ? "danger" : undefined} href="/tasks?view=overdue" />
        <Stat label="Upcoming appointments" value={d.upcomingAppointments.length} hint="Next 7 days" href="/appointments" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          {d.finance && (
            <Card>
              <CardHeader title="Money in and out" description={periodLabel[0].toUpperCase() + periodLabel.slice(1)} action={<Link href="/reports" className="text-sm font-medium text-accent hover:underline">Reports</Link>} />
              <div className="p-4 sm:p-5">
                <MoneyBars data={d.finance.chart} currency={cur} granularity={d.finance.chartGranularity} />
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="My tasks" action={<Link href="/tasks?view=mine" className="text-sm font-medium text-accent hover:underline">All my tasks</Link>} />
            {d.myTasks.length === 0 ? (
              <EmptyState compact icon={<CheckCircle2 />} title="Nothing on your list" description="Tasks assigned to you will appear here." />
            ) : (
              <ul className="divide-y divide-line">
                {d.myTasks.map((t) => {
                  const due = t.dueDate ? relativeDueLabel(t.dueDate, d.today) : null;
                  return (
                    <li key={t.id}>
                      <Link href={`/tasks?task=${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-subtle/60 sm:px-5">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">{t.title}</span>
                          {t.customerName && <span className="block truncate text-xs text-ink-3">{t.customerName}</span>}
                        </span>
                        <StatusBadge kind="priority" value={t.priority} />
                        {due && (
                          <span className={cn("text-xs whitespace-nowrap", due.tone === "danger" ? "font-medium text-danger" : due.tone === "warning" ? "text-warning" : "text-ink-3")}>
                            {due.label}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Recent activity" />
            {d.activity.length === 0 ? (
              <EmptyState compact title="No activity yet" description="Changes made by you and your team will show up here." />
            ) : (
              <ul className="divide-y divide-line">
                {d.activity.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-4 py-3 text-sm sm:px-5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="text-ink">{a.summary}</span>
                      <span className="block text-xs text-ink-3">
                        {a.actorName ?? "Someone"} · {timeAgo(a.createdAt)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Needs attention" />
            {d.needsAttention.length === 0 ? (
              <EmptyState compact icon={<CheckCircle2 />} title="All clear" description="Nothing overdue right now." />
            ) : (
              <ul className="divide-y divide-line">
                {d.needsAttention.map((n, i) => (
                  <li key={i}>
                    <Link href={n.href} className="flex items-start gap-3 px-4 py-3 hover:bg-subtle/60 sm:px-5">
                      {n.tone === "danger" ? (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{n.title}</span>
                        <span className="block text-xs text-ink-3">{n.detail}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Coming up" action={<Link href="/appointments" className="text-sm font-medium text-accent hover:underline">Calendar</Link>} />
            {d.upcomingAppointments.length === 0 ? (
              <EmptyState
                compact
                icon={<CalendarDays />}
                title="No appointments this week"
                action={can(ctx, "appointments.manage") ? <QuickActionButton kind="appointment" size="sm">Schedule one</QuickActionButton> : undefined}
              />
            ) : (
              <ul className="divide-y divide-line">
                {d.upcomingAppointments.map((a) => (
                  <li key={a.id} className="flex gap-3 px-4 py-3 sm:px-5">
                    <div className="w-14 shrink-0 text-center">
                      <p className="text-[11px] font-medium text-ink-3 uppercase">
                        {localDateOf(a.startsAt, tz) === d.today ? "Today" : formatDate(localDateOf(a.startsAt, tz), df).slice(0, 5)}
                      </p>
                      <p className="tabular text-sm font-semibold">{formatTime(a.startsAt, tz)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{a.title}</p>
                      <p className="truncate text-xs text-ink-3">{[a.customerName, a.employeeName].filter(Boolean).join(" · ") || "No customer"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
