import { z } from "zod";
import { withSystem, withTenant } from "./db";
import type { Ctx } from "./types";
import { todayIn, formatDateTime } from "@/lib/time";

export type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export async function listNotifications(ctx: Ctx, limit = 20): Promise<{ items: Notification[]; unread: number }> {
  return withTenant(ctx, async (tx) => {
    const items = await tx<Notification[]>`
      select id, kind, title, body, link, read_at, created_at from notifications
      where user_id = ${ctx.userId} and business_id = ${ctx.businessId}
      order by created_at desc limit ${Math.min(limit, 100)}`;
    const [{ unread }] = await tx<{ unread: number }[]>`
      select count(*)::int as unread from notifications where user_id = ${ctx.userId} and business_id = ${ctx.businessId} and read_at is null`;
    return { items, unread };
  });
}

export async function markNotificationsRead(ctx: Ctx, id?: string) {
  const one = id && z.uuid().safeParse(id).success ? id : null;
  await withTenant(ctx, (tx) => tx`
    update notifications set read_at = now()
    where user_id = ${ctx.userId} and business_id = ${ctx.businessId} and read_at is null
      ${one ? tx`and id = ${one}` : tx``}`);
}

/**
 * Scheduled job (run from cron, not from a browser tab): creates reminders for overdue tasks, appointments in
 * the next 24 hours. Dedupe keys make it safe to run repeatedly.
 */
export async function runScheduledNotifications(now = new Date()): Promise<{ created: number }> {
  return withSystem(async (tx) => {
    const businesses = await tx<{ id: string; timezone: string; dateFormat: "dd/MM/yyyy" | "MM/dd/yyyy" | "yyyy-MM-dd" }[]>`
      select id, timezone, date_format from businesses`;
    let created = 0;
    for (const b of businesses) {
      const today = todayIn(b.timezone, now);
      const overdue = await tx<{ id: string; title: string; assigneeId: string; dueDate: string }[]>`
        select t.id, t.title, t.assignee_id, t.due_date from tasks t
        join memberships m on m.business_id = t.business_id and m.user_id = t.assignee_id and m.status = 'active'
        where t.business_id = ${b.id} and t.archived_at is null and t.status <> 'completed' and t.due_date < ${today}
        limit 2000`;
      for (const t of overdue) {
        const r = await tx`
          insert into notifications (business_id, user_id, kind, title, body, link, dedupe_key)
          values (${b.id}, ${t.assigneeId}, 'task.overdue', ${`Overdue: ${t.title}`.slice(0, 200)}, ${`Was due ${t.dueDate}`},
                  ${`/tasks?task=${t.id}`}, ${`task-overdue:${t.id}:${t.dueDate}`})
          on conflict (user_id, dedupe_key) do nothing`;
        created += r.count;
      }
      const soon = await tx<{ id: string; title: string; employeeId: string; startsAt: Date }[]>`
        select a.id, a.title, a.employee_id, a.starts_at from appointments a
        join memberships m on m.business_id = a.business_id and m.user_id = a.employee_id and m.status = 'active'
        where a.business_id = ${b.id} and a.status = 'scheduled' and a.starts_at > ${now}
          and a.starts_at <= ${new Date(now.getTime() + 24 * 3600_000)}`;
      for (const a of soon) {
        const r = await tx`
          insert into notifications (business_id, user_id, kind, title, body, link, dedupe_key)
          values (${b.id}, ${a.employeeId}, 'appointment.upcoming', ${`Upcoming: ${a.title}`.slice(0, 200)},
                  ${formatDateTime(a.startsAt, b.timezone, b.dateFormat)}, ${"/appointments"},
                  ${`appt-upcoming:${a.id}:${a.startsAt.toISOString()}`})
          on conflict (user_id, dedupe_key) do nothing`;
        created += r.count;
      }
    }
    // Keep the table small.
    await tx`delete from notifications where created_at < now() - interval '90 days'`;
    await tx`delete from rate_limits where reset_at < now() - interval '1 day'`;
    await tx`delete from sessions where expires_at < now()`;
    return { created };
  });
}
