"use server";

import { runAction } from "@/server/action";
import { createAppointment, updateAppointment, setAppointmentStatus, APPOINTMENT_STATUS_LABELS, type AppointmentStatus } from "@/server/appointments";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export async function saveAppointmentAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    if (id) {
      await updateAppointment(ctx, id, formDataToObject(fd));
      return { data: { id }, message: "Appointment saved" };
    }
    const newId = await createAppointment(ctx, formDataToObject(fd));
    return { data: { id: newId }, message: "Appointment scheduled" };
  });
}

export async function setAppointmentStatusAction(id: string, status: string) {
  return runAction(async (ctx) => {
    await setAppointmentStatus(ctx, id, status);
    return { message: `Marked as ${APPOINTMENT_STATUS_LABELS[status as AppointmentStatus]?.toLowerCase() ?? status}` };
  });
}
