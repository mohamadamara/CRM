"use client";

import {
  createContext,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import type { ActionResult } from "@/lib/errors";
import { useToast } from "./toast";
import { buttonClass } from "./primitives";
import { Loader2 } from "lucide-react";

type FormState = { pending: boolean; fieldErrors: Record<string, string>; successCount: number };
const FormContext = createContext<FormState>({ pending: false, fieldErrors: {}, successCount: 0 });
export const useFormState = () => useContext(FormContext);

export type ServerAction<T = unknown> = (prev: ActionResult<T> | null, fd: FormData) => Promise<ActionResult<T>>;

/**
 * Form wired to a server action. Validation errors keep what the user typed (no automatic reset),
 * field errors appear under each field, the submit button is disabled while saving (no double submits),
 * and success/failure is announced with a toast.
 */
export function ActionForm<T>({
  action,
  children,
  onSuccess,
  onError,
  className,
  resetOnSuccess,
  silent,
  id,
}: {
  action: ServerAction<T>;
  children: ReactNode;
  onSuccess?: (result: { data?: T; message?: string }) => void;
  onError?: (result: { error: string; fieldErrors?: Record<string, string> }) => void;
  className?: string;
  resetOnSuccess?: boolean;
  silent?: boolean;
  id?: string;
}) {
  // The wrapper also counts successful saves (used to rotate idempotency keys) without extra state updates.
  const [wrapped, formAction, pending] = useActionState(
    async (prev: { result: ActionResult<T>; okCount: number } | null, fd: FormData) => {
      const result = await action(prev?.result ?? null, fd);
      return { result, okCount: (prev?.okCount ?? 0) + (result.ok ? 1 : 0) };
    },
    null,
  );
  const state = wrapped?.result ?? null;
  const successCount = wrapped?.okCount ?? 0;
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const handled = useRef<unknown>(null);

  useEffect(() => {
    if (!state || handled.current === state) return;
    handled.current = state;
    if (state.ok) {
      if (state.message && !silent) toast.success(state.message);
      if (resetOnSuccess) formRef.current?.reset();
      onSuccess?.({ data: state.data, message: state.message });
    } else {
      toast.error(state.error);
      onError?.(state);
      const firstKey = state.fieldErrors ? Object.keys(state.fieldErrors)[0] : null;
      if (firstKey && formRef.current) {
        const el = formRef.current.querySelector<HTMLElement>(`[name="${CSS.escape(firstKey)}"]`);
        el?.focus();
      }
    }
  }, [state, toast, onSuccess, onError, resetOnSuccess, silent]);

  return (
    <FormContext value={{ pending, successCount, fieldErrors: state && !state.ok ? (state.fieldErrors ?? {}) : {} }}>
      <form
        id={id}
        ref={formRef}
        // POST (never GET) so fields such as passwords can never end up in a URL, even before JavaScript loads.
        method="post"
        noValidate
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          const fd = new FormData(e.currentTarget);
          startTransition(() => formAction(fd));
        }}
      >
        {children}
      </form>
    </FormContext>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  className,
  form,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  size?: "sm" | "md" | "lg";
  className?: string;
  form?: string;
}) {
  const { pending } = useFormState();
  return (
    <button type="submit" form={form} disabled={pending} aria-busy={pending} className={buttonClass(variant, size, className)}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/**
 * A per-submission key so that resubmitting the same form (double click, network retry) is recorded once.
 * A new key is used after each successful save, so a reused form records the next entry normally.
 */
export function IdempotencyKey() {
  const [base] = useState(() => crypto.randomUUID());
  const { successCount } = useFormState();
  return <input type="hidden" name="idempotencyKey" value={`${base}:${successCount}`} />;
}

// ------------------------------------------------------------------ fields

const control =
  "w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 transition-colors " +
  "hover:border-[#c2bcb1] focus:border-accent focus:ring-2 focus:ring-accent/15 focus:outline-none " +
  "disabled:bg-subtle disabled:text-ink-3 aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/15";

export function Field({
  label,
  name,
  hint,
  required,
  children,
  className,
  optional,
}: {
  label: ReactNode;
  name: string;
  hint?: ReactNode;
  required?: boolean;
  optional?: boolean;
  children: (props: { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const { fieldErrors } = useFormState();
  const error = fieldErrors[name];
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 flex items-baseline gap-1.5 text-[13px] font-medium text-ink">
        {label}
        {required && <span className="text-danger" aria-hidden>*</span>}
        {optional && <span className="text-xs font-normal text-ink-3">optional</span>}
      </label>
      {children({ id, name, "aria-invalid": !!error, "aria-describedby": describedBy })}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-[84px] py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(control, "h-10 appearance-none bg-[length:16px] bg-[position:right_10px_center] bg-no-repeat pe-8 rtl:bg-[position:left_10px_center]", className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%2386817a'%3E%3Cpath d='M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z'/%3E%3C/svg%3E\")" }}
      {...props}
    >
      {children}
    </select>
  );
}

export function Checkbox({ label, hint, className, ...props }: ComponentProps<"input"> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <input id={id} type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-[var(--color-accent)]" {...props} />
      <label htmlFor={id} className="text-sm text-ink">
        {label}
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </label>
    </div>
  );
}

export function FormError() {
  const { fieldErrors } = useFormState();
  const err = fieldErrors._form;
  return err ? <p className="text-sm text-danger">{err}</p> : null;
}
