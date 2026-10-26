import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/session";
import { getProjectDetail } from "@/server/projects";
import { Avatar, Card, CardHeader, EmptyState, KeyValue, PageHeader, Progress, Section } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { QuickAddTask, TaskList } from "@/components/tasks";
import { ProjectHeaderActions, ProjectStatusSwitch } from "../project-ui";
import { can } from "@/lib/permissions";
import { formatMoney, toDecimalString } from "@/lib/money";
import { formatDate, formatDateTime, timeAgo, todayIn } from "@/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const d = await getProjectDetail(ctx, (await params).id);
  return { title: d?.project.name ?? "Job" };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const data = await getProjectDetail(ctx, id);
  if (!data) notFound();
  const { project: p, tasks, appointments, expensesTotal, activity } = data;
  const df = ctx.business.dateFormat;
  const tz = ctx.business.timezone;
  const today = todayIn(tz);
  const manage = can(ctx, "projects.manage");
  const finance = can(ctx, "finance.view");

  return (
    <>
      <PageHeader
        back={{ href: "/projects", label: "Jobs" }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {p.name} <StatusBadge kind="project" value={p.status} />
          </span>
        }
        description={
          p.customerId ? (
            <Link href={`/customers/${p.customerId}`} className="text-accent hover:underline">
              {p.customerName}
            </Link>
          ) : (
            "No customer linked"
          )
        }
        actions={
          manage ? (
            <>
              <ProjectStatusSwitch id={p.id} status={p.status} />
              <ProjectHeaderActions
                initial={{
                  id: p.id,
                  name: p.name,
                  description: p.description,
                  customer: p.customerId ? { id: p.customerId, label: p.customerName ?? "Customer" } : null,
                  status: p.status,
                  priority: p.priority,
                  startDate: p.startDate,
                  dueDate: p.dueDate,
                  price: p.priceMinor !== null && p.currency ? toDecimalString(p.priceMinor, p.currency.trim()) : null,
                  currency: p.currency?.trim() ?? null,
                  notes: p.notes,
                  memberIds: p.members.map((m) => m.userId),
                }}
              />
            </>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Tasks"
              description={p.totalTasks ? `${p.doneTasks} of ${p.totalTasks} done` : "Break the job into steps"}
            />
            {p.totalTasks > 0 && (
              <div className="border-b border-line px-4 py-3 sm:px-5">
                <Progress value={p.doneTasks} total={p.totalTasks} />
              </div>
            )}
            {manage && <QuickAddTask projectId={p.id} customerId={p.customerId ?? undefined} placeholder="Add a step and press Enter…" />}
            <TaskList tasks={tasks} today={today} emptyTitle="No tasks in this job yet" />
          </Card>

          <Section title="Appointments">
            {appointments.length === 0 ? (
              <EmptyState compact title="No appointments linked" />
            ) : (
              <ul className="space-y-2.5">
                {appointments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium">{a.title}</span>
                      <span className="block text-xs text-ink-3">
                        {formatDateTime(a.startsAt, tz, df)}
                        {a.employeeName ? ` · ${a.employeeName}` : ""}
                      </span>
                    </span>
                    <StatusBadge kind="appointment" value={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Activity">
            {activity.length === 0 ? (
              <EmptyState compact title="No activity yet" />
            ) : (
              <ul className="space-y-2.5">
                {activity.map((e) => (
                  <li key={e.id} className="text-sm">
                    {e.summary}
                    <span className="block text-xs text-ink-3">
                      {e.actorName ?? "Someone"} · {timeAgo(e.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Details">
            <KeyValue
              items={[
                { label: "Start", value: formatDate(p.startDate, df) },
                { label: "Due", value: formatDate(p.dueDate, df) },
                { label: "Priority", value: <span className="capitalize">{p.priority}</span> },
                ...(finance ? [{ label: "Agreed price", value: p.priceMinor !== null && p.currency ? formatMoney(p.priceMinor, p.currency.trim()) : null }] : []),
              ]}
            />
            {p.description && <p className="mt-4 text-sm whitespace-pre-wrap text-ink-2">{p.description}</p>}
            {p.notes && <p className="mt-3 rounded-lg bg-subtle p-3 text-sm whitespace-pre-wrap text-ink-2">{p.notes}</p>}
          </Section>

          <Section title="Team">
            {p.members.length === 0 ? (
              <p className="text-sm text-ink-3">No one assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {p.members.map((m) => (
                  <li key={m.userId} className="flex items-center gap-2.5 text-sm">
                    <Avatar name={m.name} size="sm" /> {m.name}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {finance && expensesTotal && expensesTotal.length > 0 && (
            <Section title="Money">
              <ul className="space-y-2 text-sm">
                {expensesTotal.map((e) => (
                  <li key={e.currency} className="flex justify-between text-ink-2">
                    <span>Expenses</span>
                    <span className="tabular">{formatMoney(e.totalMinor, e.currency.trim())}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

        </div>
      </div>
    </>
  );
}
