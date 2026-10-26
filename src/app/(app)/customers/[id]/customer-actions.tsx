"use client";

import { useRouter } from "next/navigation";
import { Archive, CalendarPlus, FilePlus, Pencil, RotateCcw } from "lucide-react";
import { ConfirmButton, DialogButton, ActionButton } from "@/components/ui/actions";
import { AppointmentForm, CustomerForm, ProjectForm } from "@/components/forms/record-forms";
import { archiveCustomerAction } from "@/app/actions/customers";
import { useApp } from "@/components/app-context";
import type { Customer } from "@/server/customers";

export function CustomerActions({ customer }: { customer: Customer }) {
  const router = useRouter();
  return (
    <>
      <DialogButton label="Edit" icon={<Pencil className="h-4 w-4" />} title="Edit customer" size="sm" dialogSize="lg">
        {(close) => (
          <CustomerForm
            initial={{
              id: customer.id,
              name: customer.name,
              phone: customer.phone,
              email: customer.email,
              company: customer.company,
              address: customer.address,
              status: customer.status,
              tags: customer.tags,
              notes: customer.notes,
            }}
            onCancel={close}
            onDone={close}
          />
        )}
      </DialogButton>
      {customer.archivedAt ? (
        <ActionButton run={() => archiveCustomerAction(customer.id, false)} size="sm">
          <RotateCcw className="h-4 w-4" /> Restore
        </ActionButton>
      ) : (
        <ConfirmButton
          size="sm"
          variant="ghost"
          title={`Archive ${customer.name}?`}
          description="Archived customers are hidden from lists and pickers. Their tasks, invoices and history are kept, and you can restore them any time."
          confirmLabel="Archive"
          run={() => archiveCustomerAction(customer.id, true)}
          onDone={() => router.push("/customers")}
        >
          <Archive className="h-4 w-4" /> Archive
        </ConfirmButton>
      )}
    </>
  );
}

export function CustomerQuickButtons({ customer }: { customer: { id: string; label: string } }) {
  const app = useApp();
  const router = useRouter();
  return (
    <div className="flex gap-1">
      {app.can("appointments.manage") && (
        <DialogButton label="Schedule" icon={<CalendarPlus className="h-4 w-4" />} title="Schedule appointment" size="sm" variant="ghost" dialogSize="lg">
          {(close) => <AppointmentForm initial={{ customer }} onCancel={close} onDone={close} />}
        </DialogButton>
      )}
      {app.can("projects.manage") && (
        <DialogButton label="New job" icon={<FilePlus className="h-4 w-4" />} title="Create job" size="sm" variant="ghost" dialogSize="lg">
          {(close) => (
            <ProjectForm
              initial={{ customer }}
              onCancel={close}
              onDone={(id) => {
                close();
                router.push(`/projects/${id}`);
              }}
            />
          )}
        </DialogButton>
      )}
    </div>
  );
}
