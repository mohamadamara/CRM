import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, monthLabel } from "@/lib/time";

/** ‹ Oct 2026 › — links to the same page for the previous / next month. `month` is the first day of the month. */
export function MonthSwitcher({ base, month, current }: { base: string; month: string; current: string }) {
  const href = (m: string) => `${base}?month=${m.slice(0, 7)}`;
  const btn = "flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-surface hover:bg-subtle";
  return (
    <div className="flex items-center gap-2">
      <Link href={href(addMonths(month, -1))} className={btn} aria-label="Previous month">
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
      </Link>
      <span className="min-w-24 text-center text-sm font-semibold">{monthLabel(month)}</span>
      <Link href={href(addMonths(month, 1))} className={btn} aria-label="Next month">
        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
      </Link>
      {month !== current && (
        <Link href={base} className="text-sm font-medium text-accent hover:underline">
          This month
        </Link>
      )}
    </div>
  );
}
