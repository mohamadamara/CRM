"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/errors";
import { Dialog } from "./dialog";
import { Button } from "./primitives";
import { useToast } from "./toast";
import { cn } from "@/lib/cn";

type Run = () => Promise<ActionResult<unknown>>;

/** Runs a server action from a button, with a toast and an optional "Undo". */
export function ActionButton({
  run,
  children,
  undo,
  variant = "secondary",
  size = "md",
  className,
  title,
  onDone,
}: {
  run: Run;
  children: ReactNode;
  undo?: Run;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "icon";
  className?: string;
  title?: string;
  onDone?: () => void;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      title={title}
      aria-label={title}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await run();
          if (res.ok) {
            onDone?.();
            toast.success(
              res.message ?? "Done",
              undo
                ? {
                    label: "Undo",
                    onClick: async () => {
                      const r = await undo();
                      if (r.ok) toast.success("Undone");
                      else toast.error(r.error);
                    },
                  }
                : undefined,
            );
          } else toast.error(res.error);
        })
      }
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </Button>
  );
}

type ConfirmOptions = {
  run: (reason: string) => Promise<ActionResult<unknown>>;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  reason?: { label: string; required?: boolean; placeholder?: string };
  onDone?: () => void;
};

/** Controlled confirmation dialog (never a browser prompt), optionally asking for a reason. */
export function ConfirmDialog({
  open,
  onClose,
  run,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  reason,
  onDone,
}: ConfirmOptions & { open: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const toast = useToast();
  const blocked = reason?.required && text.trim().length < 3;
  return (
    <Dialog
      open={open}
      onClose={() => !pending && onClose()}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            disabled={pending || blocked}
            onClick={() =>
              start(async () => {
                const res = await run(text.trim());
                if (res.ok) {
                  toast.success(res.message ?? "Done");
                  setText("");
                  onClose();
                  onDone?.();
                } else toast.error(res.error);
              })
            }
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && <div className="text-sm text-ink-2">{description}</div>}
      {reason && (
        <label className="mt-4 block">
          <span className="mb-1.5 block text-[13px] font-medium">
            {reason.label}
            {!reason.required && <span className="ms-1.5 text-xs font-normal text-ink-3">optional</span>}
          </span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={reason.placeholder}
            autoFocus
            className={cn(
              "h-10 w-full rounded-lg border border-line-strong px-3 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15",
            )}
          />
        </label>
      )}
    </Dialog>
  );
}

/** A button that asks for confirmation before running a destructive or important action. */
export function ConfirmButton({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...options
}: ConfirmOptions & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "icon";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} {...options} />
    </>
  );
}

/** A button that opens a dialog with arbitrary content (usually a form). */
export function DialogButton({
  label,
  title,
  description,
  children,
  variant = "secondary",
  size = "md",
  dialogSize,
  className,
  icon,
}: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  children: (close: () => void) => ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "subtle";
  size?: "sm" | "md" | "icon";
  dialogSize?: "sm" | "md" | "lg" | "xl";
  className?: string;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {icon}
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title} description={description} size={dialogSize}>
        {children(() => setOpen(false))}
      </Dialog>
    </>
  );
}
