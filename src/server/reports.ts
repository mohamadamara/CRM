import { withTenant } from "./db";
import type { Ctx } from "./types";
import { can } from "@/lib/permissions";
import { forbidden } from "@/lib/errors";
import { todayIn } from "@/lib/time";
import { monthlySummary, categoryBreakdown, type MonthlySummary } from "./finance";

export type Reports = {
  monthly: MonthlySummary[] | null;
  categories: { kind: "income" | "expense"; category: string; currency: string; totalMinor: number }[] | null;
  invoicedInPeriod: { currency: string; invoicedMinor: number; count: number }[] | null;
  overdueInvoices: { id: string; number: string; customerName: string; dueDate: string; currency: string; balanceMinor: number }[] | null;
  outstandingByCustomer: { customerId: string; customerName: string; currency: string; balanceMinor: number; invoices: number }[] | null;
  teamCompletion: { userId: string; name: string; completed: number; open: number; overdue: number; onTimeRate: number | null }[] | null;
  customers: { newInPeriod: number; active: number; leads: number };
};

export async function getReports(ctx: Ctx, from: string, to: string): Promise<Reports> {
  if (!can(ctx, "reports.view")) throw forbidden();
  const finance = can(ctx, "finance.view");
  const today = todayIn(ctx.business.timezone);
  const [monthly, categories] = finance ? await Promise.all([monthlySummary(ctx, from, to), categoryBreakdown(ctx, from, to)]) : [null, null];
  return withTenant(ctx, async (tx) => {
    const [invoiced, overdue, outstanding, team, [customers]] = await Promise.all([
      finance
        ? tx<NonNullable<Reports["invoicedInPeriod"]>>`
            select currency, sum(total_minor)::bigint as invoiced_minor, count(*)::int as count from invoices
            where business_id = ${ctx.businessId} and status not in ('draft', 'void') and issue_date between ${from} and ${to}
            group by currency order by 1`
        : Promise.resolve(null),
      finance
        ? tx<NonNullable<Reports["overdueInvoices"]>>`
            select i.id, i.number, c.name as customer_name, i.due_date, i.currency, i.total_minor - i.amount_paid_minor as balance_minor
            from invoices i join customers c on c.id = i.customer_id
            where i.business_id = ${ctx.businessId} and i.status in ('issued', 'partially_paid') and i.due_date < ${today}
            order by i.due_date limit 200`
        : Promise.resolve(null),
      finance
        ? tx<NonNullable<Reports["outstandingByCustomer"]>>`
            select c.id as customer_id, c.name as customer_name, i.currency,
              sum(i.total_minor - i.amount_paid_minor)::bigint as balance_minor, count(*)::int as invoices
            from invoices i join customers c on c.id = i.customer_id
            where i.business_id = ${ctx.businessId} and i.status in ('issued', 'partially_paid')
            group by c.id, c.name, i.currency order by 4 desc limit 200`
        : Promise.resolve(null),
      can(ctx, "reports.team")
        ? tx<NonNullable<Reports["teamCompletion"]>>`
            select m.user_id, p.name,
              count(t.id) filter (where t.status = 'completed' and (t.completed_at at time zone ${ctx.business.timezone})::date between ${from} and ${to})::int as completed,
              count(t.id) filter (where t.status <> 'completed')::int as open,
              count(t.id) filter (where t.status <> 'completed' and t.due_date < ${today})::int as overdue,
              round(100.0 * count(t.id) filter (where t.status = 'completed' and t.due_date is not null
                    and (t.completed_at at time zone ${ctx.business.timezone})::date between ${from} and ${to}
                    and (t.completed_at at time zone ${ctx.business.timezone})::date <= t.due_date)
                / nullif(count(t.id) filter (where t.status = 'completed' and t.due_date is not null
                    and (t.completed_at at time zone ${ctx.business.timezone})::date between ${from} and ${to}), 0))::int as on_time_rate
            from memberships m join people p on p.id = m.user_id
            left join tasks t on t.business_id = m.business_id and t.assignee_id = m.user_id and t.archived_at is null
            where m.business_id = ${ctx.businessId} and m.status = 'active'
            group by m.user_id, p.name order by p.name`
        : Promise.resolve(null),
      tx<Reports["customers"][]>`
        select count(*) filter (where (created_at at time zone ${ctx.business.timezone})::date between ${from} and ${to})::int as new_in_period,
               count(*) filter (where status = 'active')::int as active,
               count(*) filter (where status = 'lead')::int as leads
        from customers where business_id = ${ctx.businessId} and archived_at is null`,
    ]);
    return {
      monthly,
      categories,
      invoicedInPeriod: invoiced,
      overdueInvoices: overdue,
      outstandingByCustomer: outstanding,
      teamCompletion: team,
      customers,
    };
  });
}
