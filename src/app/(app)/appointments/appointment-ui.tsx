"use client";

import { useState } from "react";
import { Clock, MapPin, User } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton, ConfirmButton } from "@/components/ui/actions";
import { Button } from "@/components/ui/primitives";
import { AppointmentForm } from "@/components/forms/record-forms";
import { StatusBadge } from "@/components/status";
import { useApp } from "@/components/app-context";
import { setAppointmentStatusAction } from "@/app/actions/appointments";
import { cn } from "@/lib/cn";

export type ApptItem = {
  id: string;
  title: string;
  status: string;
  start: string; // HH:MM local
  end: string;
  date: string; // local date
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  employeeId: string | null;
  employeeName: string | null;
  projectId: string | null;
  projectName: string | null;
  location: string | null;
  notes: string | null;
};

export function AppointmentChip({ a, compact }: { a: ApptItem; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const app = useApp();
  const manage = app.can("appointments.manage");
  const close = () => {
    setOpen(false);
    setEditing(false);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "block w-full rounded-lg border-s-[3px] px-2 py-1.5 text-start transition-colors",
          a.status === "cancelled"
            ? "border-line-strong bg-subtle text-ink-3 line-through"
            : a.status === "completed"
              ? "border-success bg-success-soft/70 hover:bg-success-soft"
              : a.status === "no_show"
                ? "border-danger bg-danger-soft/70"
                : "border-accent bg-accent-soft/70 hover:bg-accent-soft",
        )}
      >
        <span className="tabular block text-[11px] font-medium text-ink-2">
          {a.start}
          {!compact && `–${a.end}`}
        </span>
        <span className="block truncate text-xs font-medium text-ink">{a.title}</span>
        {!compact && (a.customerName || a.employeeName) && (
          <span className="block truncate text-[11px] text-ink-3">{[a.customerName, a.employeeName].filter(Boolean).join(" · ")}</span>
        )}
      </button>
      <Dialog open={open} onClose={close} title={editing ? "Edit appointment" : a.title} size="lg">
        {editing ? (
          <AppointmentForm
            initial={{
              id: a.id,
              title: a.title,
              date: a.date,
              startTime: a.start,
              endTime: a.end,
              employeeId: a.employeeId,
              customer: a.customerId ? { id: a.customerId, label: a.customerName ?? "Customer" } : null,
              project: a.projectId ? { id: a.projectId, label: a.projectName ?? "Job" } : null,
              location: a.location,
              notes: a.notes,
            }}
            onCancel={() => setEditing(false)}
            onDone={close}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge kind="appointment" value={a.status} />
            </div>
            <ul className="space-y-2 text-sm">
              <li className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-ink-3" /> {app.fmtDate(a.date)} · {a.start}–{a.end}
              </li>
              {a.customerName && (
                <li className="flex items-center gap-2">
                  <User className="h-4 w-4 text-ink-3" />
                  <a href={`/customers/${a.customerId}`} className="text-accent hover:underline">
                    {a.customerName}
                  </a>
                  {a.customerPhone && (
                    <a href={`tel:${a.customerPhone.replace(/[^\d+]/g, "")}`} className="text-ink-3 hover:text-ink">
                      {a.customerPhone}
                    </a>
                  )}
                </li>
              )}
              {a.employeeName && (
                <li className="flex items-center gap-2 text-ink-2">
                  <User className="h-4 w-4 text-ink-3" /> With {a.employeeName}
                </li>
              )}
              {a.location && (
                <li className="flex items-center gap-2 text-ink-2">
                  <MapPin className="h-4 w-4 text-ink-3" /> {a.location}
                </li>
              )}
              {a.projectName && (
                <li className="text-ink-2">
                  Job:{" "}
                  <a href={`/projects/${a.projectId}`} className="text-accent hover:underline">
                    {a.projectName}
                  </a>
                </li>
              )}
            </ul>
            {a.notes && <p className="rounded-lg bg-subtle p-3 text-sm whitespace-pre-wrap">{a.notes}</p>}
            {manage && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                {a.status !== "cancelled" && (
                  <Button variant="primary" onClick={() => setEditing(true)}>
                    Edit or reschedule
                  </Button>
                )}
                {a.status === "scheduled" && (
                  <ActionButton run={() => setAppointmentStatusAction(a.id, "completed")} onDone={close}>
                    Mark completed
                  </ActionButton>
                )}
                {a.status === "scheduled" && (
                  <ActionButton run={() => setAppointmentStatusAction(a.id, "no_show")} onDone={close} variant="ghost">
                    No-show
                  </ActionButton>
                )}
                {a.status !== "scheduled" && (
                  <ActionButton run={() => setAppointmentStatusAction(a.id, "scheduled")} onDone={close} variant="ghost">
                    Set back to scheduled
                  </ActionButton>
                )}
                {a.status !== "cancelled" && (
                  <ConfirmButton
                    variant="ghost"
                    title="Cancel this appointment?"
                    description="The time slot becomes free again. The appointment stays in the history."
                    confirmLabel="Cancel appointment"
                    run={() => setAppointmentStatusAction(a.id, "cancelled")}
                    onDone={close}
                  >
                    Cancel appointment
                  </ConfirmButton>
                )}
              </div>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

export function NewAppointmentButton({ date }: { date: string }) {
  const [open, setOpen] = useState(false);
  const app = useApp();
  if (!app.can("appointments.manage")) return null;
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        Schedule
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Schedule appointment" size="lg">
        <AppointmentForm initial={{ date }} onCancel={() => setOpen(false)} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}
