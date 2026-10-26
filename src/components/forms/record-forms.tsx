"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { ActionForm, Checkbox, Field, IdempotencyKey, Input, Select, SubmitButton, Textarea, useFormState } from "@/components/ui/form";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Button } from "@/components/ui/primitives";
import { useApp } from "@/components/app-context";
import { saveCustomerAction } from "@/app/actions/customers";
import { saveTaskAction } from "@/app/actions/tasks";
import { saveAppointmentAction } from "@/app/actions/appointments";
import { saveProjectAction } from "@/app/actions/projects";
import { saveIncomeAction, saveExpenseAction } from "@/app/actions/money";
import { COMMON_CURRENCIES, PAYMENT_METHODS } from "@/lib/money";
import { addDays } from "@/lib/time";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/categories";
import { cn } from "@/lib/cn";

type Ref = { id: string; label: string } | null;
type Done = (id: string) => void;

function FormActions({ onCancel, submitLabel }: { onCancel?: () => void; submitLabel: string }) {
  return (
    <div className="flex justify-end gap-2 border-t border-line pt-4">
      {onCancel && (
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
      <SubmitButton>{submitLabel}</SubmitButton>
    </div>
  );
}

/** Keeps forms short: optional fields stay hidden until asked for (or when they already have values). */
function MoreFields({ children, initiallyOpen, label = "More details" }: { children: React.ReactNode; initiallyOpen?: boolean; label?: string }) {
  const [open, setOpen] = useState(!!initiallyOpen);
  const { fieldErrors } = useFormState();
  const show = open || Object.keys(fieldErrors).length > 0;
  return (
    <>
      {!show && (
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          <ChevronDown className="h-4 w-4" /> {label}
        </button>
      )}
      <div className={cn("space-y-4", !show && "hidden")}>{children}</div>
    </>
  );
}

function AssigneeSelect(props: { id: string; name: string; defaultValue?: string | null; "aria-invalid"?: boolean }) {
  const app = useApp();
  return (
    <Select {...props} defaultValue={props.defaultValue ?? ""}>
      <option value="">Unassigned</option>
      {app.members.map((m) => (
        <option key={m.userId} value={m.userId}>
          {m.name}
          {m.userId === app.userId ? " (me)" : ""}
        </option>
      ))}
    </Select>
  );
}

// ------------------------------------------------------------------ customer

export type CustomerInitial = {
  id?: string;
  name?: string;
  phone?: string | null;
  email?: string | null;
  company?: string | null;
  address?: string | null;
  status?: string;
  tags?: string[];
  notes?: string | null;
};

export function CustomerForm({ initial, onDone, onCancel }: { initial?: CustomerInitial; onDone?: Done; onCancel?: () => void }) {
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const editing = !!initial?.id;
  return (
    <ActionForm
      action={saveCustomerAction}
      className="space-y-4"
      onSuccess={(r) => r.data && onDone?.(r.data.id)}
      onError={(r) => setDuplicate(r.fieldErrors?._duplicate ? r.error : null)}
    >
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="Name" name="name" required>
        {(p) => <Input {...p} defaultValue={initial?.name} autoFocus placeholder="Full name or business name" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" name="phone" optional>
          {(p) => <Input {...p} type="tel" inputMode="tel" defaultValue={initial?.phone ?? ""} autoComplete="off" />}
        </Field>
        <Field label="Email" name="email" optional>
          {(p) => <Input {...p} type="email" defaultValue={initial?.email ?? ""} autoComplete="off" />}
        </Field>
      </div>
      <MoreFields initiallyOpen={editing}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company" name="company" optional>
            {(p) => <Input {...p} defaultValue={initial?.company ?? ""} />}
          </Field>
          <Field label="Status" name="status">
            {(p) => (
              <Select {...p} defaultValue={initial?.status ?? "active"}>
                <option value="lead">Lead (potential customer)</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label="Address" name="address" optional>
          {(p) => <Input {...p} defaultValue={initial?.address ?? ""} />}
        </Field>
        <Field label="Tags" name="tags" optional hint="Separate with commas, e.g. vip, monthly">
          {(p) => <Input {...p} defaultValue={initial?.tags?.join(", ") ?? ""} />}
        </Field>
        <Field label="Notes" name="notes" optional>
          {(p) => <Textarea {...p} defaultValue={initial?.notes ?? ""} rows={3} />}
        </Field>
      </MoreFields>
      {duplicate && !editing && (
        <div className="rounded-lg border border-[#f6dcb5] bg-warning-soft p-3 text-sm text-warning">
          <p>{duplicate}</p>
          <Checkbox name="allowDuplicate" label="It's a different customer — save anyway" className="mt-2" />
        </div>
      )}
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save changes" : "Add customer"} />
    </ActionForm>
  );
}

// ------------------------------------------------------------------ task

export type TaskInitial = {
  id?: string;
  title?: string;
  description?: string | null;
  status?: string;
  priority?: string;
  assigneeId?: string | null;
  dueDate?: string | null;
  customer?: Ref;
  project?: Ref;
  canEditDetails?: boolean;
};

export function TaskForm({ initial, onDone, onCancel }: { initial?: TaskInitial; onDone?: Done; onCancel?: () => void }) {
  const app = useApp();
  const manage = app.can("tasks.manage");
  const editing = !!initial?.id;
  const today = app.today;
  return (
    <ActionForm action={saveTaskAction} className="space-y-4" onSuccess={(r) => r.data && onDone?.(r.data.id)}>
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="What needs to be done?" name="title" required>
        {(p) => <Input {...p} defaultValue={initial?.title} autoFocus placeholder="e.g. Call Dana about the quote" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Due date" name="dueDate" optional hint={!editing ? <DueShortcuts today={today} /> : undefined}>
          {(p) => <Input {...p} type="date" defaultValue={initial?.dueDate ?? ""} />}
        </Field>
        {manage ? (
          <Field label="Assign to" name="assigneeId">
            {(p) => <AssigneeSelect {...p} defaultValue={initial?.assigneeId ?? (editing ? null : null)} />}
          </Field>
        ) : (
          <input type="hidden" name="assigneeId" value={initial?.assigneeId ?? app.userId} />
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Priority" name="priority">
          {(p) => (
            <Select {...p} defaultValue={initial?.priority ?? "medium"}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          )}
        </Field>
        <Field label="Status" name="status">
          {(p) => (
            <Select {...p} defaultValue={initial?.status ?? "todo"}>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="waiting">Waiting / blocked</option>
              <option value="completed">Completed</option>
            </Select>
          )}
        </Field>
      </div>
      <MoreFields initiallyOpen={!!(initial?.customer || initial?.project || initial?.description)} label="Link a customer or job, add notes">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Customer" name="customerId" optional>
            {(p) => <EntityPicker kind="customer" {...p} defaultValue={initial?.customer} allowCreate={app.can("customers.manage")} />}
          </Field>
          <Field label="Job" name="projectId" optional>
            {(p) => <EntityPicker kind="project" {...p} defaultValue={initial?.project} />}
          </Field>
        </div>
        <Field label="Notes" name="description" optional>
          {(p) => <Textarea {...p} defaultValue={initial?.description ?? ""} rows={3} />}
        </Field>
      </MoreFields>
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save task" : "Create task"} />
    </ActionForm>
  );
}

function DueShortcuts({ today }: { today: string }) {
  const set = (value: string) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const input = e.currentTarget.closest("div")?.parentElement?.querySelector<HTMLInputElement>('input[name="dueDate"]');
    if (input) input.value = value;
  };
  return (
    <span className="flex gap-2">
      <button type="button" className="text-accent hover:underline" onClick={set(today)}>
        Today
      </button>
      <button type="button" className="text-accent hover:underline" onClick={set(addDays(today, 1))}>
        Tomorrow
      </button>
      <button type="button" className="text-accent hover:underline" onClick={set(addDays(today, 7))}>
        Next week
      </button>
    </span>
  );
}

// ------------------------------------------------------------------ appointment

export type AppointmentInitial = {
  id?: string;
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  employeeId?: string | null;
  customer?: Ref;
  project?: Ref;
  location?: string | null;
  notes?: string | null;
};

export function AppointmentForm({ initial, onDone, onCancel }: { initial?: AppointmentInitial; onDone?: Done; onCancel?: () => void }) {
  const app = useApp();
  const editing = !!initial?.id;
  const [outside, setOutside] = useState(false);
  return (
    <ActionForm
      action={saveAppointmentAction}
      className="space-y-4"
      onSuccess={(r) => r.data && onDone?.(r.data.id)}
      onError={(r) => setOutside(!!r.fieldErrors?.allowOutsideHours)}
    >
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="Title" name="title" required>
        {(p) => <Input {...p} defaultValue={initial?.title} autoFocus placeholder="e.g. Haircut, Site visit, Repair" />}
      </Field>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Date" name="date" required className="col-span-2 sm:col-span-1">
          {(p) => <Input {...p} type="date" defaultValue={initial?.date ?? app.today} />}
        </Field>
        <Field label="Start" name="startTime" required>
          {(p) => <Input {...p} type="time" step={300} defaultValue={initial?.startTime ?? "09:00"} />}
        </Field>
        <Field label="End" name="endTime" required>
          {(p) => <Input {...p} type="time" step={300} defaultValue={initial?.endTime ?? "10:00"} />}
        </Field>
      </div>
      <p className="-mt-2 text-xs text-ink-3">Times are in {app.business.timezone.replace(/_/g, " ")}.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer" name="customerId" optional>
          {(p) => <EntityPicker kind="customer" {...p} defaultValue={initial?.customer} allowCreate />}
        </Field>
        <Field label="Team member" name="employeeId" optional>
          {(p) => <AssigneeSelect {...p} defaultValue={initial?.employeeId} />}
        </Field>
      </div>
      <MoreFields initiallyOpen={!!(initial?.project || initial?.location || initial?.notes)} label="Location, job and notes">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location" name="location" optional>
            {(p) => <Input {...p} defaultValue={initial?.location ?? ""} />}
          </Field>
          <Field label="Job" name="projectId" optional>
            {(p) => <EntityPicker kind="project" {...p} defaultValue={initial?.project} />}
          </Field>
        </div>
        <Field label="Notes" name="notes" optional>
          {(p) => <Textarea {...p} defaultValue={initial?.notes ?? ""} rows={2} />}
        </Field>
      </MoreFields>
      {outside && (
        <div className="rounded-lg border border-[#f6dcb5] bg-warning-soft p-3">
          <Checkbox name="allowOutsideHours" label="Book outside business hours" />
        </div>
      )}
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save appointment" : "Schedule"} />
    </ActionForm>
  );
}

// ------------------------------------------------------------------ project / job

export type ProjectInitial = {
  id?: string;
  name?: string;
  description?: string | null;
  customer?: Ref;
  status?: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  price?: string | null;
  currency?: string | null;
  notes?: string | null;
  memberIds?: string[];
};

export function ProjectForm({ initial, onDone, onCancel }: { initial?: ProjectInitial; onDone?: Done; onCancel?: () => void }) {
  const app = useApp();
  const editing = !!initial?.id;
  const showPrice = app.can("finance.view");
  return (
    <ActionForm action={saveProjectAction} className="space-y-4" onSuccess={(r) => r.data && onDone?.(r.data.id)}>
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="Job name" name="name" required>
        {(p) => <Input {...p} defaultValue={initial?.name} autoFocus placeholder="e.g. Kitchen renovation – Levi family" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer" name="customerId" optional>
          {(p) => <EntityPicker kind="customer" {...p} defaultValue={initial?.customer} allowCreate />}
        </Field>
        <Field label="Status" name="status">
          {(p) => (
            <Select {...p} defaultValue={initial?.status ?? "planned"}>
              <option value="planned">Planned</option>
              <option value="in_progress">In progress</option>
              <option value="waiting">Waiting</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          )}
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium text-ink">Team on this job</legend>
        <div className="flex flex-wrap gap-2">
          {app.members.map((m) => (
            <label key={m.userId} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-2.5 py-1.5 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
              <input type="checkbox" name="memberIds" value={m.userId} defaultChecked={initial?.memberIds?.includes(m.userId)} className="accent-[var(--color-accent)]" />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Start date" name="startDate" optional>
          {(p) => <Input {...p} type="date" defaultValue={initial?.startDate ?? ""} />}
        </Field>
        <Field label="Due date" name="dueDate" optional>
          {(p) => <Input {...p} type="date" defaultValue={initial?.dueDate ?? ""} />}
        </Field>
        <Field label="Priority" name="priority">
          {(p) => (
            <Select {...p} defaultValue={initial?.priority ?? "medium"}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          )}
        </Field>
      </div>
      <MoreFields initiallyOpen={!!(initial?.description || initial?.notes || initial?.price)} label="Price, description and notes">
        {showPrice && (
          <div className="grid grid-cols-[1fr_120px] gap-4">
            <Field label="Agreed price" name="price" optional>
              {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.price ?? ""} placeholder="0.00" />}
            </Field>
            <Field label="Currency" name="currency">
              {(p) => <CurrencySelect {...p} defaultValue={initial?.currency ?? app.business.currency} />}
            </Field>
          </div>
        )}
        <Field label="Description" name="description" optional>
          {(p) => <Textarea {...p} defaultValue={initial?.description ?? ""} rows={3} />}
        </Field>
        <Field label="Internal notes" name="notes" optional>
          {(p) => <Textarea {...p} defaultValue={initial?.notes ?? ""} rows={2} />}
        </Field>
      </MoreFields>
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save job" : "Create job"} />
    </ActionForm>
  );
}

export function CurrencySelect(props: { id?: string; name: string; defaultValue: string; onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void }) {
  const list = COMMON_CURRENCIES.includes(props.defaultValue) ? COMMON_CURRENCIES : [props.defaultValue, ...COMMON_CURRENCIES];
  return (
    <Select {...props}>
      {list.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </Select>
  );
}

// ------------------------------------------------------------------ income & expense

function CategoryInput({ list, defaultValue, ...p }: { id: string; name: string; list: string[]; defaultValue: string }) {
  return (
    <>
      <Input {...p} defaultValue={defaultValue} list={`${p.id}-list`} autoComplete="off" />
      <datalist id={`${p.id}-list`}>
        {list.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </>
  );
}

export type IncomeInitial = {
  id?: string;
  amount?: string;
  currency?: string;
  receivedOn?: string;
  category?: string;
  customer?: Ref;
  description?: string | null;
  paymentMethod?: string;
  reference?: string | null;
};

export function IncomeForm({ initial, onDone, onCancel }: { initial?: IncomeInitial; onDone?: Done; onCancel?: () => void }) {
  const app = useApp();
  const editing = !!initial?.id;
  return (
    <ActionForm action={saveIncomeAction} className="space-y-4" onSuccess={(r) => r.data && onDone?.(r.data.id)}>
      {initial?.id ? <input type="hidden" name="id" value={initial.id} /> : <IdempotencyKey />}
      <p className="text-sm text-ink-3">Record money you actually received. For students, use “Got paid” on the Students page.</p>
      <div className="grid grid-cols-[1fr_110px] gap-4">
        <Field label="Amount received" name="amount" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.amount ?? ""} autoFocus placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Currency" name="currency">
          {(p) => <CurrencySelect {...p} defaultValue={initial?.currency ?? app.business.currency} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date received" name="receivedOn" required>
          {(p) => <Input {...p} type="date" defaultValue={initial?.receivedOn ?? app.today} />}
        </Field>
        <Field label="Category" name="category" required>
          {(p) => <CategoryInput {...p} list={INCOME_CATEGORIES} defaultValue={initial?.category ?? "Sales"} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer" name="customerId" optional>
          {(p) => <EntityPicker kind="customer" {...p} defaultValue={initial?.customer} allowCreate />}
        </Field>
        <Field label="Payment method" name="paymentMethod">
          {(p) => (
            <Select {...p} defaultValue={initial?.paymentMethod ?? "cash"}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <MoreFields initiallyOpen={!!(initial?.description || initial?.reference)} label="Description and reference">
        <Field label="Description" name="description" optional>
          {(p) => <Input {...p} defaultValue={initial?.description ?? ""} />}
        </Field>
        <Field label="Reference" name="reference" optional hint="Receipt number, transfer ID, check number…">
          {(p) => <Input {...p} defaultValue={initial?.reference ?? ""} />}
        </Field>
      </MoreFields>
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save" : "Record income"} />
    </ActionForm>
  );
}

export type ExpenseInitial = {
  id?: string;
  amount?: string;
  currency?: string;
  spentOn?: string;
  category?: string;
  supplier?: string | null;
  description?: string | null;
  paymentMethod?: string;
  project?: Ref;
};

export function ExpenseForm({ initial, onDone, onCancel }: { initial?: ExpenseInitial; onDone?: Done; onCancel?: () => void }) {
  const app = useApp();
  const editing = !!initial?.id;
  return (
    <ActionForm action={saveExpenseAction} className="space-y-4" onSuccess={(r) => r.data && onDone?.(r.data.id)}>
      {initial?.id ? <input type="hidden" name="id" value={initial.id} /> : <IdempotencyKey />}
      <div className="grid grid-cols-[1fr_110px] gap-4">
        <Field label="Amount paid" name="amount" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.amount ?? ""} autoFocus placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Currency" name="currency">
          {(p) => <CurrencySelect {...p} defaultValue={initial?.currency ?? app.business.currency} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" name="spentOn" required>
          {(p) => <Input {...p} type="date" defaultValue={initial?.spentOn ?? app.today} />}
        </Field>
        <Field label="Category" name="category" required>
          {(p) => <CategoryInput {...p} list={EXPENSE_CATEGORIES} defaultValue={initial?.category ?? "Supplies"} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier" name="supplier" optional>
          {(p) => <Input {...p} defaultValue={initial?.supplier ?? ""} placeholder="Who did you pay?" />}
        </Field>
        <Field label="Payment method" name="paymentMethod">
          {(p) => (
            <Select {...p} defaultValue={initial?.paymentMethod ?? "card"}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Receipt" name="receipt" optional hint="Photo or PDF, up to 10 MB">
        {(p) => <Input {...p} type="file" accept="image/*,application/pdf" className="h-auto py-2 file:me-3 file:rounded-md file:border-0 file:bg-subtle file:px-2.5 file:py-1 file:text-sm" />}
      </Field>
      <MoreFields initiallyOpen={!!(initial?.description || initial?.project)} label="Description and job">
        <Field label="Description" name="description" optional>
          {(p) => <Input {...p} defaultValue={initial?.description ?? ""} />}
        </Field>
        <Field label="Job" name="projectId" optional>
          {(p) => <EntityPicker kind="project" {...p} defaultValue={initial?.project} />}
        </Field>
      </MoreFields>
      <FormActions onCancel={onCancel} submitLabel={editing ? "Save" : "Record expense"} />
    </ActionForm>
  );
}
