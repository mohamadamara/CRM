import { formatMoney } from "@/lib/money";
import { monthLabel } from "@/lib/time";

/**
 * Server-rendered bar chart of money in vs. money out (single currency).
 * Bars are an SVG that stretches to the card; labels are HTML so they stay readable at any width.
 */
export function MoneyBars({
  data,
  currency,
  granularity,
}: {
  data: { bucket: string; incomeMinor: number; expenseMinor: number }[];
  currency: string;
  granularity: "day" | "month";
}) {
  const max = Math.max(1, ...data.flatMap((d) => [d.incomeMinor, d.expenseMinor]));
  const hasData = data.some((d) => d.incomeMinor > 0 || d.expenseMinor > 0);
  const label = (b: string) => (granularity === "month" ? monthLabel(b + "-01").split(" ")[0] : String(Number(b.slice(8, 10))));
  const every = Math.max(1, Math.ceil(data.length / 8));
  const W = data.length * 10;
  const H = 100;

  return (
    <figure>
      <div className="mb-3 flex items-center gap-4 text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-accent" aria-hidden /> Money in
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#d8b48a]" aria-hidden /> Money out
        </span>
        <span className="ms-auto text-ink-3">
          Highest: {formatMoney(hasData ? max : 0, currency)}
        </span>
      </div>
      {!hasData ? (
        <div className="flex h-[160px] items-center justify-center rounded-lg border border-dashed border-line text-sm text-ink-3">
          No income or expenses recorded in this period yet.
        </div>
      ) : (
        <>
          <div className="relative h-[160px] border-b border-line-strong" dir="ltr">
            {[0.25, 0.5, 0.75].map((g) => (
              <div key={g} className="absolute inset-x-0 border-t border-line/70" style={{ bottom: `${g * 100}%` }} aria-hidden />
            ))}
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={`Money in and out per ${granularity}`}>
              {data.map((d, i) => {
                const hi = (d.incomeMinor / max) * H;
                const he = (d.expenseMinor / max) * H;
                return (
                  <g key={d.bucket}>
                    <title>{`${d.bucket}: in ${formatMoney(d.incomeMinor, currency)}, out ${formatMoney(d.expenseMinor, currency)}`}</title>
                    <rect x={i * 10 + 1.5} y={H - hi} width={3.2} height={hi} fill="var(--color-accent)" />
                    <rect x={i * 10 + 5.3} y={H - he} width={3.2} height={he} fill="#d8b48a" />
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mt-1.5 grid text-[11px] text-ink-3" style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }} dir="ltr" aria-hidden>
            {data.map((d, i) => (
              <span key={d.bucket} className="text-center whitespace-nowrap">
                {i % every === 0 ? label(d.bucket) : ""}
              </span>
            ))}
          </div>
          <table className="sr-only">
            <caption>Money in and out</caption>
            <thead>
              <tr>
                <th>Period</th>
                <th>In</th>
                <th>Out</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.bucket}>
                  <td>{d.bucket}</td>
                  <td>{formatMoney(d.incomeMinor, currency)}</td>
                  <td>{formatMoney(d.expenseMinor, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </figure>
  );
}
