import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/cn";

type Params = Record<string, string | undefined>;

export function hrefWith(base: string, params: Params, patch: Params): string {
  const merged = { ...params, ...patch };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") qs.set(k, v);
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export function Tabs({ items, className }: { items: { href: string; label: ReactNode; active: boolean; count?: number }[]; className?: string }) {
  return (
    <nav className={cn("-mx-1 flex gap-1 overflow-x-auto px-1 pb-px", className)} aria-label="Views">
      {items.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
            t.active ? "bg-surface text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:bg-hover hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className={cn("tabular rounded-full px-1.5 text-xs", t.active ? "bg-accent-soft text-accent-ink" : "bg-subtle text-ink-3")}>{t.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

/** Search + filters as a plain GET form: works without JavaScript and keeps the URL shareable. */
export function FilterBar({
  action,
  q,
  placeholder = "Search…",
  hidden,
  children,
}: {
  action: string;
  q?: string;
  placeholder?: string;
  hidden?: Params;
  children?: ReactNode;
}) {
  return (
    <form action={action} method="get" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      {Object.entries(hidden ?? {}).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="relative min-w-0 flex-1 sm:max-w-xs">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input
          name="q"
          defaultValue={q}
          placeholder={placeholder}
          className="h-9 w-full rounded-lg border border-line-strong bg-surface ps-9 pe-3 text-sm outline-none placeholder:text-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/15"
        />
      </label>
      {children}
      <button type="submit" className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-subtle">
        Apply
      </button>
    </form>
  );
}

export function FilterSelect({ name, value, options, label }: { name: string; value?: string; options: { value: string; label: string }[]; label: string }) {
  return (
    <label className="flex items-center">
      <span className="sr-only">{label}</span>
      <select
        name={name}
        defaultValue={value ?? ""}
        className="h-9 rounded-lg border border-line-strong bg-surface ps-3 pe-8 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
      >
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pagination({ base, params, page, pageSize, total }: { base: string; params: Params; page: number; pageSize: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-3">
      <span className="tabular">
        {from}–{to} of {total}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <PageLink href={page > 1 ? hrefWith(base, params, { page: String(page - 1) }) : null} label="Previous page">
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </PageLink>
          <span className="tabular px-2 text-ink-2">
            {page} / {pages}
          </span>
          <PageLink href={page < pages ? hrefWith(base, params, { page: String(page + 1) }) : null} label="Next page">
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </PageLink>
        </div>
      )}
    </div>
  );
}

function PageLink({ href, label, children }: { href: string | null; label: string; children: ReactNode }) {
  const cls = "flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface";
  return href ? (
    <Link href={href} aria-label={label} className={cn(cls, "text-ink hover:bg-subtle")}>
      {children}
    </Link>
  ) : (
    <span aria-hidden className={cn(cls, "text-ink-3 opacity-50")}>
      {children}
    </span>
  );
}
