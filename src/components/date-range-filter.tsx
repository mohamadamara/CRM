import type { ReactNode } from "react";
import { Search } from "lucide-react";

/** GET filter form with search, date range and extra fields. */
export function DateRangeFilter({
  action,
  q,
  from,
  to,
  children,
}: {
  action: string;
  q?: string;
  from?: string;
  to?: string;
  children?: ReactNode;
}) {
  const input = "h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15";
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <label className="relative min-w-0 flex-1 sm:max-w-xs">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input name="q" defaultValue={q} placeholder="Search…" className={`${input} w-full ps-9`} />
      </label>
      <div className="flex items-center gap-1.5">
        <label className="sr-only" htmlFor={`${action}-from`}>
          From
        </label>
        <input id={`${action}-from`} type="date" name="from" defaultValue={from} className={input} />
        <span className="text-ink-3">–</span>
        <label className="sr-only" htmlFor={`${action}-to`}>
          To
        </label>
        <input id={`${action}-to`} type="date" name="to" defaultValue={to} className={input} />
      </div>
      {children}
      <button className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-subtle">Apply</button>
    </form>
  );
}
