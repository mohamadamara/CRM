"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { ArrowDownCircle, ArrowUpCircle, BookOpen, Building, HandCoins, HardHat, PiggyBank, Wallet } from "lucide-react";
import { ActionForm, Field, IdempotencyKey, Input, Select, SubmitButton } from "@/components/ui/form";
import { useApp } from "@/components/app-context";
import { AddBillButton, AddStudentButton, AddWorkerButton } from "@/components/flow";
import { addLessonsAction, ownerMoneyAction, payoutAction, studentPaymentAction } from "@/app/actions/flow";
import { saveExpenseAction, saveIncomeAction } from "@/app/actions/money";
import { BILL_CATEGORIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/categories";
import { PAYMENT_METHODS } from "@/lib/money";
import { cn } from "@/lib/cn";

export type AddKind = "lesson" | "paid" | "worker" | "bill" | "expense" | "income" | "in" | "out";

// amount: the usual price / salary / bill; owes: what a student owes now (to pre-fill a payment).
type Person = { id: string; name: string; amount: string; hint: string; owes?: string };

const TILES: { kind: AddKind; label: string; hint: string; icon: ReactNode; tone: "in" | "out" | "neutral" }[] = [
  { kind: "lesson", label: "Lesson given", hint: "A student had a lesson", icon: <BookOpen />, tone: "neutral" },
  { kind: "paid", label: "Student paid me", hint: "Money from a student", icon: <HandCoins />, tone: "in" },
  { kind: "worker", label: "Pay a worker", hint: "Salary", icon: <HardHat />, tone: "out" },
  { kind: "bill", label: "Pay rent / bill", hint: "Rent, electricity…", icon: <Building />, tone: "out" },
  { kind: "expense", label: "Other expense", hint: "Anything else you paid", icon: <ArrowUpCircle />, tone: "out" },
  { kind: "income", label: "Other income", hint: "Money from anywhere else", icon: <ArrowDownCircle />, tone: "in" },
  { kind: "in", label: "I put money in", hint: "From my own pocket", icon: <PiggyBank />, tone: "neutral" },
  { kind: "out", label: "I took money out", hint: "For myself", icon: <Wallet />, tone: "neutral" },
];

export function AddHub({
  initial,
  students,
  workers,
  bills,
  teachers,
}: {
  initial: AddKind | null;
  students: Person[];
  workers: Person[];
  bills: Person[];
  teachers: { id: string; name: string }[];
}) {
  const [kind, setKind] = useState<AddKind | null>(initial);
  const panel = useRef<HTMLDivElement>(null);
  // Bumped after each save so the form starts fresh for the next entry.
  const [round, setRound] = useState(0);
  const done = () => setRound((r) => r + 1);
  const tile = TILES.find((t) => t.kind === kind);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          {TILES.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => {
                setKind(t.kind);
                // On phones the form sits below the buttons: bring it into view.
                setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
              }}
              aria-pressed={kind === t.kind}
              className={cn(
                "flex flex-col items-start gap-2 rounded-xl border bg-surface p-4 text-start shadow-card transition-colors [&_svg]:h-6 [&_svg]:w-6",
                kind === t.kind ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-line-strong",
              )}
            >
              <span className={cn(t.tone === "in" ? "text-success" : t.tone === "out" ? "text-[#a8743f]" : "text-accent")}>{t.icon}</span>
              <span className="text-[15px] leading-tight font-semibold text-ink">{t.label}</span>
              <span className="text-xs text-ink-3">{t.hint}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 rounded-xl border border-dashed border-line-strong p-4">
          <p className="mb-3 text-sm font-medium text-ink-2">Someone or something new?</p>
          <div className="flex flex-wrap gap-2">
            <AddStudentButton />
            <AddWorkerButton />
            <AddBillButton categories={BILL_CATEGORIES} />
          </div>
        </div>
      </div>

      <div ref={panel} className="scroll-mt-20 rounded-xl border border-line bg-surface shadow-card lg:sticky lg:top-20 lg:self-start">
        {!tile ? (
          <div className="flex min-h-48 items-center justify-center p-6 text-center text-sm text-ink-3">Choose what happened, and fill in the details here.</div>
        ) : (
          <>
            <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5 [&_svg]:h-5 [&_svg]:w-5">
              <span className="text-accent">{tile.icon}</span>
              <h2 className="text-[15px] font-semibold">{tile.label}</h2>
            </div>
            <div className="p-5" key={`${kind}-${round}`}>
              {kind === "lesson" && <LessonEntry students={students} teachers={teachers} onDone={done} />}
              {kind === "paid" && <StudentPaidEntry students={students} onDone={done} />}
              {kind === "worker" && <PayoutEntry kind="worker" people={workers} onDone={done} />}
              {kind === "bill" && <PayoutEntry kind="bill" people={bills} onDone={done} />}
              {kind === "expense" && <ExpenseEntry onDone={done} />}
              {kind === "income" && <IncomeEntry onDone={done} />}
              {(kind === "in" || kind === "out") && <OwnerEntry direction={kind} onDone={done} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ shared bits

function MethodField() {
  return (
    <Field label="Paid by" name="paymentMethod">
      {(p) => (
        <Select {...p} defaultValue="cash">
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function AmountField({ name = "amount", label = "Amount", value }: { name?: string; label?: string; value?: string }) {
  const app = useApp();
  return (
    <Field label={`${label} (${app.business.currency})`} name={name} required>
      {(p) => <Input {...p} key={value} inputMode="decimal" defaultValue={value ?? ""} placeholder="0.00" className="tabular text-lg" />}
    </Field>
  );
}

function DateField({ name, label = "Date" }: { name: string; label?: string }) {
  const app = useApp();
  return (
    <Field label={label} name={name} required>
      {(p) => <Input {...p} type="date" defaultValue={app.today} />}
    </Field>
  );
}

function Save({ label = "Save" }: { label?: string }) {
  return <SubmitButton className="w-full">{label}</SubmitButton>;
}

function PersonPicker({
  name,
  label,
  people,
  onPick,
  emptyText,
  emptyHref,
}: {
  name: string;
  label: string;
  people: Person[];
  onPick: (p: Person | null) => void;
  emptyText: string;
  emptyHref: string;
}) {
  if (people.length === 0) {
    return (
      <p className="rounded-lg bg-subtle p-3 text-sm text-ink-2">
        {emptyText}{" "}
        <Link href={emptyHref} className="font-medium text-accent hover:underline">
          Add one first
        </Link>
        .
      </p>
    );
  }
  return (
    <Field label={label} name={name} required>
      {(p) => (
        <Select {...p} defaultValue="" onChange={(e) => onPick(people.find((x) => x.id === e.target.value) ?? null)} autoFocus>
          <option value="" disabled>
            Choose…
          </option>
          {people.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
              {x.hint ? ` — ${x.hint}` : ""}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

// ------------------------------------------------------------------ the forms

function LessonEntry({ students, teachers, onDone }: { students: Person[]; teachers: { id: string; name: string }[]; onDone: () => void }) {
  const [who, setWho] = useState<Person | null>(null);
  return (
    <ActionForm action={addLessonsAction} className="space-y-4" onSuccess={onDone}>
      <PersonPicker name="studentId" label="Student" people={students} onPick={setWho} emptyText="You have no students yet." emptyHref="/students" />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Lessons" name="lessonCount" required>
          {(p) => <Input {...p} type="number" min={1} max={100} defaultValue={1} />}
        </Field>
        <AmountField name="price" label="Price each" value={who?.amount} />
      </div>
      <DateField name="lessonDate" />
      {teachers.length > 0 && (
        <Field label="Teacher" name="workerId" optional>
          {(p) => (
            <Select {...p} defaultValue="">
              <option value="">—</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Save label="Save lesson" />
    </ActionForm>
  );
}

function StudentPaidEntry({ students, onDone }: { students: Person[]; onDone: () => void }) {
  const [who, setWho] = useState<Person | null>(null);
  return (
    <ActionForm action={studentPaymentAction} className="space-y-4" onSuccess={onDone}>
      <IdempotencyKey />
      <PersonPicker name="studentId" label="Student" people={students} onPick={setWho} emptyText="You have no students yet." emptyHref="/students" />
      <AmountField value={who?.owes} />
      <div className="grid grid-cols-2 gap-4">
        <DateField name="receivedOn" />
        <MethodField />
      </div>
      <Save label="Save payment" />
    </ActionForm>
  );
}

function PayoutEntry({ kind, people, onDone }: { kind: "worker" | "bill"; people: Person[]; onDone: () => void }) {
  const app = useApp();
  const [who, setWho] = useState<Person | null>(null);
  return (
    <ActionForm action={payoutAction} className="space-y-4" onSuccess={onDone}>
      <IdempotencyKey />
      <PersonPicker
        name={kind === "worker" ? "workerId" : "billId"}
        label={kind === "worker" ? "Worker" : "Rent / bill"}
        people={people}
        onPick={setWho}
        emptyText={kind === "worker" ? "You have no workers yet." : "You have no monthly bills yet."}
        emptyHref={kind === "worker" ? "/workers" : "/bills"}
      />
      <AmountField value={who?.amount} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="For month" name="payMonth" required>
          {(p) => <Input {...p} type="month" defaultValue={app.today.slice(0, 7)} />}
        </Field>
        <DateField name="paidOn" label="Date paid" />
      </div>
      <MethodField />
      <Save label="Save payment" />
    </ActionForm>
  );
}

function ExpenseEntry({ onDone }: { onDone: () => void }) {
  return (
    <ActionForm action={saveExpenseAction} className="space-y-4" onSuccess={onDone}>
      <IdempotencyKey />
      <AmountField />
      <Field label="What for?" name="supplier" optional>
        {(p) => <Input {...p} placeholder="e.g. Books, printer ink, taxi" />}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type" name="category">
          {(p) => (
            <Select {...p} defaultValue="Supplies">
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <DateField name="spentOn" />
      </div>
      <MethodField />
      <Save label="Save expense" />
    </ActionForm>
  );
}

function IncomeEntry({ onDone }: { onDone: () => void }) {
  return (
    <ActionForm action={saveIncomeAction} className="space-y-4" onSuccess={onDone}>
      <IdempotencyKey />
      <AmountField />
      <Field label="From / what for?" name="description" optional>
        {(p) => <Input {...p} placeholder="e.g. Sold old books" />}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type" name="category">
          {(p) => (
            <Select {...p} defaultValue="Other income">
              {INCOME_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <DateField name="receivedOn" />
      </div>
      <MethodField />
      <Save label="Save income" />
    </ActionForm>
  );
}

function OwnerEntry({ direction, onDone }: { direction: "in" | "out"; onDone: () => void }) {
  return (
    <ActionForm action={ownerMoneyAction} className="space-y-4" onSuccess={onDone}>
      <input type="hidden" name="direction" value={direction} />
      <p className="text-sm text-ink-3">
        {direction === "in"
          ? "Your own money going into the business. It is not counted as income, so your profit stays real."
          : "Money you took for yourself. It is not counted as a business expense."}
      </p>
      <AmountField />
      <DateField name="happenedOn" />
      <Field label="What for?" name="note" optional>
        {(p) => <Input {...p} placeholder={direction === "in" ? "e.g. Paid the rent" : "e.g. My monthly share"} />}
      </Field>
      <Save />
    </ActionForm>
  );
}
