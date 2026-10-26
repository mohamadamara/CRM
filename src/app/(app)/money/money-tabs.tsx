"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/money", label: "Summary", exact: true },
  { href: "/money/income", label: "Income" },
  { href: "/money/expenses", label: "Expenses" },
];

export function MoneyTabs() {
  const pathname = usePathname();
  return (
    <nav className="no-print mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Money sections">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
              active ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
