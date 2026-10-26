import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireCtx } from "@/server/session";
import { listAppointments, type Appointment } from "@/server/appointments";
import { listAssignableMembers } from "@/server/team";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui/primitives";
import { FilterSelect, Tabs, hrefWith } from "@/components/ui/navigation";
import { AppointmentChip, NewAppointmentButton, type ApptItem } from "./appointment-ui";
import { can } from "@/lib/permissions";
import {
  addDays,
  dayOfWeek,
  endOfMonth,
  formatDate,
  isValidDate,
  localDateOf,
  localTimeOf,
  monthLabel,
  startOfMonth,
  startOfWeek,
  todayIn,
} from "@/lib/time";
import { cn } from "@/lib/cn";

export const metadata = { title: "Appointments" };

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toItem(a: Appointment, tz: string): ApptItem {
  return {
    id: a.id,
    title: a.title,
    status: a.status,
    start: localTimeOf(a.startsAt, tz),
    end: localTimeOf(a.endsAt, tz),
    date: localDateOf(a.startsAt, tz),
    customerId: a.customerId,
    customerName: a.customerName,
    customerPhone: a.customerPhone,
    employeeId: a.employeeId,
    employeeName: a.employeeName,
    projectId: a.projectId,
    projectName: a.projectName,
    location: a.location,
    notes: a.notes,
  };
}

type SP = { view?: string; date?: string; employee?: string; cancelled?: string };

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const tz = ctx.business.timezone;
  const df = ctx.business.dateFormat;
  const today = todayIn(tz);
  const view = ["day", "week", "month", "list"].includes(sp.view ?? "") ? sp.view! : "week";
  const anchor = sp.date && isValidDate(sp.date) ? sp.date : today;
  const ws = ctx.business.weekStartsOn;

  let from: string;
  let to: string;
  let prev: string;
  let next: string;
  let title: string;
  if (view === "day") {
    from = to = anchor;
    prev = addDays(anchor, -1);
    next = addDays(anchor, 1);
    title = `${DAY_NAMES[dayOfWeek(anchor)]}, ${formatDate(anchor, df)}`;
  } else if (view === "month") {
    from = startOfWeek(startOfMonth(anchor), ws);
    to = addDays(startOfWeek(endOfMonth(anchor), ws), 6);
    prev = addDays(startOfMonth(anchor), -1);
    next = addDays(endOfMonth(anchor), 1);
    title = monthLabel(anchor);
  } else if (view === "list") {
    from = anchor;
    to = addDays(anchor, 30);
    prev = addDays(anchor, -30);
    next = addDays(anchor, 30);
    title = `${formatDate(from, df)} – ${formatDate(to, df)}`;
  } else {
    from = startOfWeek(anchor, ws);
    to = addDays(from, 6);
    prev = addDays(from, -7);
    next = addDays(from, 7);
    title = `${formatDate(from, df)} – ${formatDate(to, df)}`;
  }

  const manage = can(ctx, "appointments.manage");
  const [appointments, members] = await Promise.all([
    listAppointments(ctx, { from, to }, { employeeId: sp.employee, includeCancelled: sp.cancelled === "1" }),
    manage ? listAssignableMembers(ctx) : Promise.resolve([]),
  ]);
  const items = appointments.map((a) => toItem(a, tz));
  const byDay = new Map<string, ApptItem[]>();
  for (const it of items) byDay.set(it.date, [...(byDay.get(it.date) ?? []), it]);
  const params = { view, date: anchor, employee: sp.employee, cancelled: sp.cancelled };
  const days = Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 }, (_, i) => addDays(from, i));

  return (
    <>
      <PageHeader
        title="Appointments"
        description={manage ? "Your team's schedule." : "Your schedule."}
        actions={<NewAppointmentButton date={anchor < today ? today : anchor} />}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LinkButton href={hrefWith("/appointments", params, { date: prev })} size="icon" aria-label="Previous">
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </LinkButton>
          <LinkButton href={hrefWith("/appointments", params, { date: today })} size="sm">
            Today
          </LinkButton>
          <LinkButton href={hrefWith("/appointments", params, { date: next })} size="icon" aria-label="Next">
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </LinkButton>
          <h2 className="ms-2 text-base font-semibold">{title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {manage && members.length > 1 && (
            <form action="/appointments" className="flex items-center gap-2">
              <input type="hidden" name="view" value={view} />
              <input type="hidden" name="date" value={anchor} />
              <FilterSelect name="employee" value={sp.employee} label="Everyone" options={members.map((m) => ({ value: m.userId, label: m.name }))} />
              <button className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-subtle">Apply</button>
            </form>
          )}
          <Tabs
            items={["day", "week", "month", "list"].map((v) => ({
              href: hrefWith("/appointments", params, { view: v }),
              label: v[0].toUpperCase() + v.slice(1),
              active: view === v,
            }))}
          />
        </div>
      </div>

      {view === "month" ? (
        <Card className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line bg-subtle/60 text-center text-xs font-medium text-ink-3">
            {Array.from({ length: 7 }, (_, i) => DAY_NAMES[(ws + i) % 7]).map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const list = byDay.get(d) ?? [];
              const inMonth = d.slice(0, 7) === anchor.slice(0, 7);
              return (
                <div key={d} className={cn("min-h-[92px] border-e border-b border-line p-1 sm:min-h-[110px] sm:p-1.5", !inMonth && "bg-subtle/40")}>
                  <a
                    href={hrefWith("/appointments", params, { view: "day", date: d })}
                    className={cn(
                      "mb-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs",
                      d === today ? "bg-accent font-semibold text-white" : inMonth ? "text-ink" : "text-ink-3",
                    )}
                  >
                    {Number(d.slice(8))}
                  </a>
                  <div className="hidden space-y-1 sm:block">
                    {list.slice(0, 3).map((a) => (
                      <AppointmentChip key={a.id} a={a} compact />
                    ))}
                    {list.length > 3 && (
                      <a href={hrefWith("/appointments", params, { view: "day", date: d })} className="block px-1 text-[11px] text-ink-3 hover:text-ink">
                        +{list.length - 3} more
                      </a>
                    )}
                  </div>
                  {list.length > 0 && <span className="block text-center text-[11px] font-medium text-accent sm:hidden">{list.length}</span>}
                </div>
              );
            })}
          </div>
        </Card>
      ) : view === "week" ? (
        <div className="grid gap-3 md:grid-cols-7">
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            return (
              <section key={d} className={cn("rounded-xl border border-line bg-surface p-2 md:min-h-[320px]", d === today && "ring-2 ring-accent/30")} aria-label={formatDate(d, df)}>
                <a href={hrefWith("/appointments", params, { view: "day", date: d })} className="mb-2 flex items-baseline justify-between px-1 md:block">
                  <span className="text-xs font-medium text-ink-3 uppercase">{DAY_NAMES[dayOfWeek(d)]}</span>
                  <span className={cn("ms-2 text-lg font-semibold md:ms-0 md:block", d === today ? "text-accent" : "text-ink")}>{Number(d.slice(8))}</span>
                </a>
                <div className="space-y-1.5">
                  {list.map((a) => (
                    <AppointmentChip key={a.id} a={a} />
                  ))}
                  {list.length === 0 && <p className="hidden px-1 text-xs text-ink-3 md:block">—</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Card>
          {items.length === 0 ? (
            <EmptyState title={view === "day" ? "Nothing scheduled this day" : "Nothing scheduled in this period"} description={manage ? "Use Schedule to book an appointment." : undefined} />
          ) : (
            <ul className="divide-y divide-line">
              {days
                .filter((d) => byDay.has(d))
                .map((d) => (
                  <li key={d} className="px-4 py-3 sm:px-5">
                    <p className="mb-2 text-xs font-semibold text-ink-3 uppercase">
                      {d === today ? "Today" : `${DAY_NAMES[dayOfWeek(d)]} ${formatDate(d, df)}`}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {byDay.get(d)!.map((a) => (
                        <AppointmentChip key={a.id} a={a} />
                      ))}
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}
      <p className="mt-3 text-xs text-ink-3">
        Times shown in {tz.replace(/_/g, " ")}.{" "}
        <a href={hrefWith("/appointments", params, { cancelled: sp.cancelled === "1" ? undefined : "1" })} className="text-accent hover:underline">
          {sp.cancelled === "1" ? "Hide cancelled" : "Show cancelled"}
        </a>
      </p>
    </>
  );
}
