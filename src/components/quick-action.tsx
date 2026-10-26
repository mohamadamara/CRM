"use client";

import type { ReactNode } from "react";
import { useQuickAdd, type QuickKind } from "@/components/shell/shell";
import { buttonClass } from "@/components/ui/primitives";

export function QuickActionButton({
  kind,
  children,
  variant = "secondary",
  size = "md",
  className,
}: {
  kind: QuickKind;
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "subtle";
  size?: "sm" | "md";
  className?: string;
}) {
  const open = useQuickAdd();
  return (
    <button type="button" onClick={() => open(kind)} className={buttonClass(variant, size, className)}>
      {children}
    </button>
  );
}
