import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Mail, MapPin, Phone } from "lucide-react";
import { requireCtx } from "@/server/session";
import { getCustomer, getCustomerOverview } from "@/server/customers";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Progress, Section } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { QuickAddTask, TaskList } from "@/components/tasks";
import { CustomerActions, CustomerQuickButtons } from "./customer-actions";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime, timeAgo, todayIn } from "@/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const c = await getCustomer(ctx, (await params).id);
  return { title: c?.name ?? "Customer" };
}

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const data = await getCustomerOverview(ctx, id);
  if (!data) notFound();
  const { customer: c, tasks, appointments, projects, timeline } = data;
  const today = todayIn(ctx.business.timezone);
  const df = ctx.business.dateFormat;
  const tz = ctx.business.timezone;
  const manage = can(ctx, "customers.manage");
  const openTasks = tasks.filter((t) => t.status !== "completed");

  return (
    <>
      <PageHeader
        back={{ href: "/customers", label: "Customers" }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {c.name}
            <StatusBadge kind="customer" value={c.status} />
            {c.archivedAt && <Badge tone="warning">Archived</Badge>}
          </span>
        }
        description={c.company ?? undefined}
        actions={manage ? <CustomerActions customer={c} /> : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title={`Tasks${openTasks.length ? ` · ${openTasks.length} open` : ""}`} action={<CustomerQuickButtons customer={{ id: c.id, label: c.name }} />} />
            <QuickAddTask customerId={c.id} placeholder={`Add a task for ${c.name}…`} />
            <TaskList
              tasks={tasks}
              today={today}
              emptyTitle="No tasks for this customer"
            />
          </Card>

          {projects.length > 0 && (
            <Card>
              <CardHeader title="Jobs" />
              <ul className="divide-y divide-line">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Link href={`/projects/${p.id}`} className="block px-4 py-3 hover:bg-subtle/60 sm:px-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-medium">{p.name}</span>
                        <StatusBadge kind="project" value={p.status} />
                      </div>
                      {p.totalTasks > 0 && (
                        <div className="mt-2">
                          <Progress value={p.doneTasks} total={p.totalTasks} />
                        </div>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="History" description="Everything that happened with this customer" />
            {timeline.length === 0 ? (
              <EmptyState compact title="No history yet" />
            ) : (
              <ol className="relative px-4 py-4 sm:px-5">
                {timeline.map((e, i) => (
                  <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < timeline.length - 1 && <span className="absolute start-[5px] top-3 h-full w-px bg-line" aria-hidden />}
                    <span className="relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-surface bg-accent ring-1 ring-line" aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm text-ink">{e.summary}</p>
                      <p className="text-xs text-ink-3">
                        {e.actorName ?? "Someone"} · <time dateTime={new Date(e.createdAt).toISOString()} title={formatDateTime(e.createdAt, tz, df)}>{timeAgo(e.createdAt)}</time>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Section title="Contact">
            <ul className="space-y-3 text-sm">
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 text-ink-3" />
                {c.phone ? (
                  <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="text-ink hover:text-accent">
                    {c.phone}
                  </a>
                ) : (
                  <span className="text-ink-3">No phone</span>
                )}
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-ink-3" />
                {c.email ? (
                  <a href={`mailto:${c.email}`} className="truncate text-ink hover:text-accent">
                    {c.email}
                  </a>
                ) : (
                  <span className="text-ink-3">No email</span>
                )}
              </li>
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 text-ink-3" />
                {c.address ? <span>{c.address}</span> : <span className="text-ink-3">No address</span>}
              </li>
            </ul>
            {c.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {c.tags.map((t) => (
                  <Link key={t} href={`/customers?tag=${encodeURIComponent(t)}`}>
                    <Badge>{t}</Badge>
                  </Link>
                ))}
              </div>
            )}
            {c.notes && <p className="mt-4 rounded-lg bg-subtle p-3 text-sm whitespace-pre-wrap text-ink-2">{c.notes}</p>}
            <p className="mt-4 text-xs text-ink-3">Customer since {formatDate(new Date(c.createdAt).toISOString().slice(0, 10), df)}</p>
          </Section>

          <Section title="Appointments">
            {appointments.length === 0 ? (
              <EmptyState compact icon={<CalendarDays />} title="No appointments" />
            ) : (
              <ul className="space-y-3">
                {appointments.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{a.title}</p>
                      <p className="text-xs text-ink-3">
                        {formatDateTime(a.startsAt, tz, df)}
                        {a.employeeName ? ` · ${a.employeeName}` : ""}
                      </p>
                    </div>
                    <StatusBadge kind="appointment" value={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

        </div>
      </div>
    </>
  );
}
