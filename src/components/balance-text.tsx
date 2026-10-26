import { formatMoney } from "@/lib/money";

/** A student's balance: positive = owes you, negative = paid in advance. */
export function BalanceText({ minor, currency }: { minor: number; currency: string }) {
  if (minor > 0) return <span className="tabular font-semibold text-warning">Owes {formatMoney(minor, currency)}</span>;
  if (minor < 0) return <span className="tabular font-medium text-success">Paid ahead {formatMoney(-minor, currency)}</span>;
  return <span className="text-ink-3">Settled</span>;
}
