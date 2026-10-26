import { z } from "zod";
import { withTenant, type Tx } from "./db";
import type { Ctx, OperatingHours } from "./types";
import { logActivity } from "./activity";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { dateString, optionalText, optionalUuid, parseInput, requiredText, timeString, uuid } from "@/lib/validation";
import { addDays, dayOfWeek, formatDateTime, localDateOf, localTimeOf, zonedTimeToUtc } from "@/lib/time";

export const APPOINTMENT_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

export type Appointment = {
  id: string;
  title: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  employeeId: string | null;
  employeeName: string | null;
  projectId: string | null;
  projectName: string | null;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  location: string | null;
  notes: string | null;
};

const appointmentSchema = z
  .object({
    title: requiredText(200, "Title"),
    customerId: optionalUuid,
    employeeId: optionalUuid,
    projectId: optionalUuid,
    date: dateString("Date"),
    startTime: timeString("Start time"),
    endTime: timeString("End time"),
    location: optionalText(300, "Location"),
    notes: optionalText(5000, "Notes"),
    allowOutsideHours: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).default(false),
  })
  .refine((d) => d.endTime > d.startTime, { error: "End time must be after the start time", path: ["endTime"] });

const select = (tx: Tx) => tx`
  select a.*, c.name as customer_name, c.phone as customer_phone, e.name as employee_name, p.name as project_name
  from appointments a
  left join customers c on c.id = a.customer_id
  left join people e on e.id = a.employee_id
  left join projects p on p.id = a.project_id`;

export async function listAppointments(
  ctx: Ctx,
  range: { from: string; to: string }, // inclusive local dates
  filters: { employeeId?: string; includeCancelled?: boolean } = {},
): Promise<Appointment[]> {
  const tz = ctx.business.timezone;
  const start = zonedTimeToUtc(range.from, "00:00", tz);
  const end = zonedTimeToUtc(addDays(range.to, 1), "00:00", tz);
  const employeeId = z.uuid().safeParse(filters.employeeId).success ? filters.employeeId! : null;
  return withTenant(ctx, (tx) => tx<Appointment[]>`
    ${select(tx)}
    where a.business_id = ${ctx.businessId} and a.starts_at < ${end} and a.ends_at > ${start}
      ${filters.includeCancelled ? tx`` : tx`and a.status <> 'cancelled'`}
      ${employeeId ? tx`and a.employee_id = ${employeeId}` : tx``}
    order by a.starts_at
    limit 1000`);
}

export async function getAppointment(ctx: Ctx, id: string): Promise<Appointment | null> {
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<Appointment[]>`${select(tx)} where a.id = ${id} and a.business_id = ${ctx.businessId}`;
    return row ?? null;
  });
}

export function isWithinOperatingHours(hours: OperatingHours, date: string, startTime: string, endTime: string): boolean {
  const day = hours[String(dayOfWeek(date))];
  if (!day) return false;
  return startTime >= day.open && endTime <= day.close;
}

async function findConflict(tx: Tx, ctx: Ctx, employeeId: string, startsAt: Date, endsAt: Date, excludeId?: string) {
  const [row] = await tx<{ title: string; startsAt: Date; employeeName: string | null }[]>`
    select a.title, a.starts_at, e.name as employee_name from appointments a left join people e on e.id = a.employee_id
    where a.business_id = ${ctx.businessId} and a.employee_id = ${employeeId}
      and a.status in ('scheduled', 'completed')
      and a.starts_at < ${endsAt} and a.ends_at > ${startsAt}
      ${excludeId ? tx`and a.id <> ${excludeId}` : tx``}
    limit 1`;
  return row ?? null;
}

function resolveTimes(ctx: Ctx, data: z.infer<typeof appointmentSchema>) {
  const tz = ctx.business.timezone;
  const startsAt = zonedTimeToUtc(data.date, data.startTime, tz);
  const endsAt = zonedTimeToUtc(data.date, data.endTime, tz);
  if (endsAt <= startsAt) throw invalid("End time must be after the start time.", { endTime: "Must be after start" });
  if (!data.allowOutsideHours && !isWithinOperatingHours(ctx.business.operatingHours, data.date, data.startTime, data.endTime)) {
    throw new AppError("validation", "This is outside your business hours. Tick “Book outside business hours” to save it anyway.", {
      allowOutsideHours: "Outside business hours",
    });
  }
  return { startsAt, endsAt };
}

async function assertNoConflict(tx: Tx, ctx: Ctx, employeeId: string | null, startsAt: Date, endsAt: Date, excludeId?: string) {
  if (!employeeId) return;
  const conflict = await findConflict(tx, ctx, employeeId, startsAt, endsAt, excludeId);
  if (conflict) {
    throw new AppError(
      "conflict",
      `${conflict.employeeName ?? "This team member"} already has “${conflict.title}” at ${formatDateTime(conflict.startsAt, ctx.business.timezone, ctx.business.dateFormat)}.`,
      { startTime: "Double booking" },
    );
  }
}

async function notifyEmployee(tx: Tx, ctx: Ctx, id: string, employeeId: string | null, title: string, startsAt: Date) {
  if (!employeeId || employeeId === ctx.userId) return;
  await tx`select app.notify(${ctx.businessId}, ${employeeId}, 'appointment.assigned', ${`New appointment: ${title}`},
    ${formatDateTime(startsAt, ctx.business.timezone, ctx.business.dateFormat)}, ${`/appointments?date=${localDateOf(startsAt, ctx.business.timezone)}`},
    ${`appt-assigned:${id}:${employeeId}:${startsAt.toISOString()}`})`;
}

export async function createAppointment(ctx: Ctx, input: unknown): Promise<string> {
  if (!can(ctx, "appointments.manage")) throw forbidden();
  const data = parseInput(appointmentSchema, input);
  const { startsAt, endsAt } = resolveTimes(ctx, data);
  return withTenant(ctx, async (tx) => {
    await assertNoConflict(tx, ctx, data.employeeId, startsAt, endsAt);
    const [row] = await tx<{ id: string }[]>`
      insert into appointments (business_id, title, customer_id, employee_id, project_id, starts_at, ends_at, location, notes, created_by)
      values (${ctx.businessId}, ${data.title}, ${data.customerId}, ${data.employeeId}, ${data.projectId}, ${startsAt}, ${endsAt},
              ${data.location}, ${data.notes}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: "appointment.created",
      entityType: "appointment",
      entityId: row.id,
      customerId: data.customerId,
      summary: `Scheduled “${data.title}” for ${formatDateTime(startsAt, ctx.business.timezone, ctx.business.dateFormat)}`,
    });
    await notifyEmployee(tx, ctx, row.id, data.employeeId, data.title, startsAt);
    return row.id;
  });
}

export async function updateAppointment(ctx: Ctx, id: string, input: unknown) {
  if (!can(ctx, "appointments.manage")) throw forbidden();
  const apptId = parseInput(uuid, id);
  const data = parseInput(appointmentSchema, input);
  const { startsAt, endsAt } = resolveTimes(ctx, data);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Appointment[]>`select * from appointments where id = ${apptId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Appointment");
    if (before.status === "cancelled") throw new AppError("invalid_state", "This appointment was cancelled. Create a new one instead.");
    await assertNoConflict(tx, ctx, data.employeeId, startsAt, endsAt, apptId);
    await tx`
      update appointments set title = ${data.title}, customer_id = ${data.customerId}, employee_id = ${data.employeeId},
        project_id = ${data.projectId}, starts_at = ${startsAt}, ends_at = ${endsAt}, location = ${data.location}, notes = ${data.notes}
      where id = ${apptId}`;
    const rescheduled = before.startsAt.getTime() !== startsAt.getTime() || before.endsAt.getTime() !== endsAt.getTime();
    await logActivity(tx, ctx, {
      type: rescheduled ? "appointment.rescheduled" : "appointment.updated",
      entityType: "appointment",
      entityId: apptId,
      customerId: data.customerId,
      summary: rescheduled
        ? `Rescheduled “${data.title}” to ${formatDateTime(startsAt, ctx.business.timezone, ctx.business.dateFormat)}`
        : `Updated appointment “${data.title}”`,
    });
    if (rescheduled || before.employeeId !== data.employeeId) await notifyEmployee(tx, ctx, apptId, data.employeeId, data.title, startsAt);
  });
}

export async function setAppointmentStatus(ctx: Ctx, id: string, statusInput: string) {
  if (!can(ctx, "appointments.manage")) throw forbidden();
  const apptId = parseInput(uuid, id);
  const status = parseInput(z.enum(APPOINTMENT_STATUSES), statusInput);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Appointment[]>`select * from appointments where id = ${apptId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Appointment");
    if (before.status === status) return;
    if (before.status === "cancelled") {
      // Restoring a cancelled slot must not create a double booking.
      await assertNoConflict(tx, ctx, before.employeeId, before.startsAt, before.endsAt, apptId);
    }
    await tx`update appointments set status = ${status} where id = ${apptId}`;
    await logActivity(tx, ctx, {
      type: `appointment.${status}`,
      entityType: "appointment",
      entityId: apptId,
      customerId: before.customerId,
      summary: `${APPOINTMENT_STATUS_LABELS[status]}: “${before.title}”`,
    });
  });
}

/** For the edit form: local date and times of an appointment in the business timezone. */
export function appointmentFormValues(a: Appointment, tz: string) {
  return {
    date: localDateOf(a.startsAt, tz),
    startTime: localTimeOf(a.startsAt, tz),
    endTime: localTimeOf(a.endsAt, tz),
  };
}
