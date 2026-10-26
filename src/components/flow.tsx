"use client";

import { useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { ActionForm, Field, IdempotencyKey, Input, Select, SubmitButton, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton, ConfirmDialog } from "@/components/ui/actions";
import { Menu, MenuItem } from "@/components/ui/menu";
import { useApp } from "@/components/app-context";
import {
  addLessonsAction,
  archiveLessonAction,
  archiveOwnerMoneyAction,
  ownerMoneyAction,
  payoutAction,
  saveBillAction,
  saveStudentAction,
  saveWorkerAction,
  studentPaymentAction,
} from "@/app/actions/flow";
import { archiveExpenseAction, archiveIncomeAction } from "@/app/actions/money";
import { PAYMENT_METHODS } from "@/lib/money";

type Variant = "primary" | "secondary" | "ghost" | "subtle";
type Opt = { id: string; name: string };

function Actions({ onCancel, label }: { onCancel: () => void; label: string }) {
  return (
    <div className="flex justify-end gap-2 border-t border-line pt-4">
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <SubmitButton>{label}</SubmitButton>
    </div>
  );
}

function MethodSelect(p: { id: string; name: string }) {
  return (
    <Select {...p} defaultValue="cash">
      {PAYMENT_METHODS.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </Select>
  );
}

/** A button that opens a dialog holding one of the forms below. */
function Opener({
  label,
  title,
  variant = "secondary",
  size = "sm",
  children,
}: {
  label: ReactNode;
  title: string;
  variant?: Variant;
  size?: "sm" | "md";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        {open && children(() => setOpen(false))}
      </Dialog>
    </>
  );
}

const rowTrigger = (p: { onClick: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => (
  <button {...p} className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink" aria-label="More actions">
    <MoreHorizontal className="h-4 w-4" />
  </button>
);

// ------------------------------------------------------------------ students

export type StudentInitial = {
  id?: string;
  name?: string;
  phone?: string | null;
  parentName?: string | null;
  lessonPrice?: string;
  notes?: string | null;
  status?: string;
};

function StudentForm({ initial, onDone }: { initial?: StudentInitial; onDone: () => void }) {
  const app = useApp();
  return (
    <ActionForm action={saveStudentAction} className="space-y-4" onSuccess={onDone}>
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="Student name" name="name" required>
        {(p) => <Input {...p} defaultValue={initial?.name} autoFocus />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Price per lesson (${app.business.currency})`} name="lessonPrice" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.lessonPrice ?? ""} placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Phone" name="phone" optional>
          {(p) => <Input {...p} type="tel" defaultValue={initial?.phone ?? ""} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Parent / who pays" name="parentName" optional>
          {(p) => <Input {...p} defaultValue={initial?.parentName ?? ""} />}
        </Field>
        <Field label="Status" name="status">
          {(p) => (
            <Select {...p} defaultValue={initial?.status ?? "active"}>
              <option value="active">Active</option>
              <option value="inactive">Stopped coming</option>
            </Select>
          )}
        </Field>
      </div>
      <Field label="Notes" name="notes" optional>
        {(p) => <Textarea {...p} defaultValue={initial?.notes ?? ""} rows={2} />}
      </Field>
      <Actions onCancel={onDone} label={initial?.id ? "Save" : "Add student"} />
    </ActionForm>
  );
}

export function AddStudentButton() {
  return (
    <Opener label="Add student" title="Add student" variant="primary">
      {(close) => <StudentForm onDone={close} />}
    </Opener>
  );
}

export function EditStudentButton({ initial }: { initial: StudentInitial }) {
  return <Opener label="Edit" title="Edit student">{(close) => <StudentForm initial={initial} onDone={close} />}</Opener>;
}

function LessonForm({ student, workers, onDone }: { student: { id: string; name: string; price: string }; workers: Opt[]; onDone: () => void }) {
  const app = useApp();
  return (
    <ActionForm action={addLessonsAction} className="space-y-4" onSuccess={onDone}>
      <input type="hidden" name="studentId" value={student.id} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date" name="lessonDate" required>
          {(p) => <Input {...p} type="date" defaultValue={app.today} />}
        </Field>
        <Field label="Lessons" name="lessonCount" required>
          {(p) => <Input {...p} type="number" min={1} max={100} defaultValue={1} />}
        </Field>
        <Field label="Price each" name="price" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={student.price} className="tabular" />}
        </Field>
      </div>
      {workers.length > 0 && (
        <Field label="Teacher" name="workerId" optional>
          {(p) => (
            <Select {...p} defaultValue="">
              <option value="">—</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label="Notes" name="notes" optional>
        {(p) => <Input {...p} />}
      </Field>
      <Actions onCancel={onDone} label="Add lesson" />
    </ActionForm>
  );
}

function StudentPaymentForm({ student, onDone }: { student: { id: string; name: string; owes: string }; onDone: () => void }) {
  const app = useApp();
  return (
    <ActionForm action={studentPaymentAction} className="space-y-4" onSuccess={onDone}>
      <IdempotencyKey />
      <input type="hidden" name="studentId" value={student.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Amount received (${app.business.currency})`} name="amount" required hint={student.owes ? `Owes ${student.owes}` : undefined}>
          {(p) => <Input {...p} inputMode="decimal" autoFocus placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Date" name="receivedOn" required>
          {(p) => <Input {...p} type="date" defaultValue={app.today} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Paid by" name="paymentMethod">
          {(p) => <MethodSelect {...p} />}
        </Field>
        <Field label="Note" name="description" optional>
          {(p) => <Input {...p} />}
        </Field>
      </div>
      <Actions onCancel={onDone} label="Record payment" />
    </ActionForm>
  );
}

export function StudentButtons({
  student,
  workers,
  size = "sm",
}: {
  student: { id: string; name: string; price: string; owes: string };
  workers: Opt[];
  size?: "sm" | "md";
}) {
  return (
    <span className="flex justify-end gap-1.5">
      <Opener label="+ Lesson" title={`Lesson for ${student.name}`} size={size}>
        {(close) => <LessonForm student={student} workers={workers} onDone={close} />}
      </Opener>
      <Opener label="Got paid" title={`Payment from ${student.name}`} size={size} variant="primary">
        {(close) => <StudentPaymentForm student={student} onDone={close} />}
      </Opener>
    </span>
  );
}

export function RemoveLessonButton({ id }: { id: string }) {
  return (
    <ActionButton run={() => archiveLessonAction(id)} variant="ghost" size="sm">
      Remove
    </ActionButton>
  );
}

export function RemovePaymentButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Remove
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Remove this payment?"
        description="It will no longer count in totals. The record is kept in the history (Money → Income, archived)."
        confirmLabel="Remove"
        reason={{ label: "Reason", placeholder: "e.g. Entered twice" }}
        run={(reason) => archiveIncomeAction(id, reason)}
      />
    </>
  );
}

// ------------------------------------------------------------------ workers

export type WorkerInitial = {
  id?: string;
  name?: string;
  phone?: string | null;
  jobTitle?: string | null;
  salary?: string;
  payDay?: number;
  startDate?: string;
  notes?: string | null;
  status?: string;
};

function WorkerForm({ initial, onDone }: { initial?: WorkerInitial; onDone: () => void }) {
  const app = useApp();
  return (
    <ActionForm action={saveWorkerAction} className="space-y-4" onSuccess={onDone}>
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="Worker name" name="name" required>
        {(p) => <Input {...p} defaultValue={initial?.name} autoFocus />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Monthly salary (${app.business.currency})`} name="salary" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.salary ?? ""} placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Pay day (day of month)" name="payDay">
          {(p) => <Input {...p} type="number" min={1} max={28} defaultValue={initial?.payDay ?? 1} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Job" name="jobTitle" optional>
          {(p) => <Input {...p} defaultValue={initial?.jobTitle ?? ""} placeholder="e.g. Teacher, Secretary" />}
        </Field>
        <Field label="Phone" name="phone" optional>
          {(p) => <Input {...p} type="tel" defaultValue={initial?.phone ?? ""} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Started working on" name="startDate" required>
          {(p) => <Input {...p} type="date" defaultValue={initial?.startDate ?? app.today.slice(0, 8) + "01"} />}
        </Field>
        <Field label="Status" name="status">
          {(p) => (
            <Select {...p} defaultValue={initial?.status ?? "active"}>
              <option value="active">Working</option>
              <option value="inactive">Left</option>
            </Select>
          )}
        </Field>
      </div>
      <Field label="Notes" name="notes" optional>
        {(p) => <Textarea {...p} defaultValue={initial?.notes ?? ""} rows={2} />}
      </Field>
      <Actions onCancel={onDone} label={initial?.id ? "Save" : "Add worker"} />
    </ActionForm>
  );
}

export function AddWorkerButton() {
  return (
    <Opener label="Add worker" title="Add worker" variant="primary">
      {(close) => <WorkerForm onDone={close} />}
    </Opener>
  );
}

export function WorkerRowMenu({ initial }: { initial: WorkerInitial }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Menu label="Worker actions" trigger={rowTrigger}>
        {(close) => (
          <MenuItem
            onSelect={() => {
              close();
              setEditing(true);
            }}
          >
            Edit
          </MenuItem>
        )}
      </Menu>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit worker">
        {editing && <WorkerForm initial={initial} onDone={() => setEditing(false)} />}
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ bills

export type BillInitial = { id?: string; name?: string; category?: string; amount?: string; dueDay?: number; status?: string };

function BillForm({ initial, categories, onDone }: { initial?: BillInitial; categories: string[]; onDone: () => void }) {
  const app = useApp();
  return (
    <ActionForm action={saveBillAction} className="space-y-4" onSuccess={onDone}>
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Field label="What is it?" name="name" required>
        {(p) => <Input {...p} defaultValue={initial?.name} autoFocus placeholder="e.g. Rent – main room, Electricity" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={`Every month (${app.business.currency})`} name="amount" required>
          {(p) => <Input {...p} inputMode="decimal" defaultValue={initial?.amount ?? ""} placeholder="0.00" className="tabular" />}
        </Field>
        <Field label="Due day" name="dueDay">
          {(p) => <Input {...p} type="number" min={1} max={28} defaultValue={initial?.dueDay ?? 1} />}
        </Field>
        <Field label="Type" name="category">
          {(p) => (
            <Select {...p} defaultValue={initial?.category ?? "Rent"}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Status" name="status">
        {(p) => (
          <Select {...p} defaultValue={initial?.status ?? "active"}>
            <option value="active">Still paying</option>
            <option value="inactive">Stopped</option>
          </Select>
        )}
      </Field>
      <Actions onCancel={onDone} label={initial?.id ? "Save" : "Add bill"} />
    </ActionForm>
  );
}

export function AddBillButton({ categories }: { categories: string[] }) {
  return (
    <Opener label="Add monthly bill" title="Add monthly bill" variant="primary">
      {(close) => <BillForm categories={categories} onDone={close} />}
    </Opener>
  );
}

export function BillRowMenu({ initial, categories }: { initial: BillInitial; categories: string[] }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Menu label="Bill actions" trigger={rowTrigger}>
        {(close) => (
          <MenuItem
            onSelect={() => {
              close();
              setEditing(true);
            }}
          >
            Edit
          </MenuItem>
        )}
      </Menu>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit bill">
        {editing && <BillForm initial={initial} categories={categories} onDone={() => setEditing(false)} />}
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ paying a worker or bill

export function PayButton({
  kind,
  id,
  name,
  month,
  amount,
  variant = "primary",
}: {
  kind: "worker" | "bill";
  id: string;
  name: string;
  month: string; // YYYY-MM
  amount: string;
  variant?: Variant;
}) {
  const app = useApp();
  return (
    <Opener label="Pay" title={`Pay ${name}`} variant={variant}>
      {(close) => (
        <ActionForm action={payoutAction} className="space-y-4" onSuccess={close}>
          <IdempotencyKey />
          <input type="hidden" name={kind === "worker" ? "workerId" : "billId"} value={id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount (${app.business.currency})`} name="amount" required>
              {(p) => <Input {...p} inputMode="decimal" defaultValue={amount} autoFocus className="tabular" />}
            </Field>
            <Field label="For month" name="payMonth" required>
              {(p) => <Input {...p} type="month" defaultValue={month} />}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date paid" name="paidOn" required>
              {(p) => <Input {...p} type="date" defaultValue={app.today} />}
            </Field>
            <Field label="Paid by" name="paymentMethod">
              {(p) => <MethodSelect {...p} />}
            </Field>
          </div>
          <Field label="Note" name="description" optional>
            {(p) => <Input {...p} />}
          </Field>
          <Actions onCancel={close} label="Record payment" />
        </ActionForm>
      )}
    </Opener>
  );
}

// ------------------------------------------------------------------ owner money

export function OwnerMoneyButton({ direction, variant = "secondary" }: { direction: "in" | "out"; variant?: Variant }) {
  const app = useApp();
  const title = direction === "in" ? "I put money into the business" : "I took money out of the business";
  return (
    <Opener label={direction === "in" ? "I put money in" : "I took money out"} title={title} variant={variant}>
      {(close) => (
        <ActionForm action={ownerMoneyAction} className="space-y-4" onSuccess={close}>
          <input type="hidden" name="direction" value={direction} />
          <p className="text-sm text-ink-3">
            {direction === "in"
              ? "Money from your own pocket. It is not counted as income, so your profit stays real."
              : "Money you took for yourself. It is not counted as an expense."}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount (${app.business.currency})`} name="amount" required>
              {(p) => <Input {...p} inputMode="decimal" autoFocus placeholder="0.00" className="tabular" />}
            </Field>
            <Field label="Date" name="happenedOn" required>
              {(p) => <Input {...p} type="date" defaultValue={app.today} />}
            </Field>
          </div>
          <Field label="What for?" name="note" optional>
            {(p) => <Input {...p} placeholder="e.g. Paid the rent because students were late" />}
          </Field>
          <Actions onCancel={close} label="Save" />
        </ActionForm>
      )}
    </Opener>
  );
}

export function RemoveOwnerMoneyButton({ id }: { id: string }) {
  return (
    <ActionButton run={() => archiveOwnerMoneyAction(id)} variant="ghost" size="sm">
      Remove
    </ActionButton>
  );
}

/** Removes one line from History. Income and expenses are archived (kept in the records), never deleted. */
export function RemoveHistoryButton({ source, id }: { source: "income" | "expense" | "owner"; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Remove
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Remove this line?"
        description="It will no longer count in any totals. A copy is kept in the records."
        confirmLabel="Remove"
        reason={source === "owner" ? undefined : { label: "Reason", placeholder: "e.g. Entered twice" }}
        run={(reason) =>
          source === "income" ? archiveIncomeAction(id, reason) : source === "expense" ? archiveExpenseAction(id, reason) : archiveOwnerMoneyAction(id)
        }
      />
    </>
  );
}
