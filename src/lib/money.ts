// Money is always handled as integer minor units (e.g. cents) together with an ISO 4217 currency code.
// Floating point is never used for stored amounts or calculations.

const decimalsCache = new Map<string, number>();

export function currencyDecimals(currency: string): number {
  const code = currency.toUpperCase();
  let d = decimalsCache.get(code);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    decimalsCache.set(code, d);
  }
  return d;
}

export function isValidCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: code });
    return true;
  } catch {
    return false;
  }
}

/** Parses user input such as "1,234.50" into minor units. Returns null when the text is not a valid amount. */
export function parseMoney(input: string | number | null | undefined, currency: string): number | null {
  if (input === null || input === undefined) return null;
  const text = String(input).trim().replace(/[\s,]/g, "").replace(/^[^\d.-]+/, "");
  if (text === "") return null;
  const decimals = currencyDecimals(currency);
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) return null;
  const whole = match[1];
  const frac = match[2] ?? "";
  if (frac.length > decimals) return null;
  const minor = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
}

/** Minor units -> plain decimal string ("1234.50"), suitable for inputs and CSV. */
export function toDecimalString(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const negative = minor < 0;
  const abs = BigInt(Math.abs(minor));
  if (decimals === 0) return (negative ? "-" : "") + abs.toString();
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export function formatMoney(minor: number, currency: string, locale = "en-US"): string {
  try {
    // Intl accepts decimal strings, which keeps formatting exact for large values.
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
      toDecimalString(minor, currency) as unknown as number,
    );
  } catch {
    return `${toDecimalString(minor, currency)} ${currency}`;
  }
}

/** Parses a quantity like "1.5" into thousandths (1500). Up to 3 decimals. */
export function parseQuantity(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const text = String(input).trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{0,3}))?$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]) * 1000 + Number((match[2] ?? "").padEnd(3, "0") || "0");
  return value > 0 && value <= 1_000_000_000 ? value : null;
}

export function formatQuantity(milli: number): string {
  const whole = Math.trunc(milli / 1000);
  const frac = String(milli % 1000).padStart(3, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

/** Integer division rounding half away from zero. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (d * 2n);
  return negative ? -q : q;
}

export function lineTotal(quantityMilli: number, unitPriceMinor: number): number {
  return Number(divRound(BigInt(quantityMilli) * BigInt(unitPriceMinor), 1000n));
}

export type InvoiceLineInput = { quantityMilli: number; unitPriceMinor: number };

export type InvoiceTotals = {
  lines: number[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
};

/**
 * Invoice arithmetic (the single source of truth, run on the server):
 *   line total = round(quantity × unit price)
 *   subtotal   = Σ line totals
 *   tax        = round((subtotal − discount) × rate)       rate in basis points (1700 = 17%)
 *   total      = subtotal − discount + tax
 */
export function computeInvoiceTotals(lines: InvoiceLineInput[], discountMinor: number, taxRateBp: number): InvoiceTotals {
  if (!Number.isInteger(discountMinor) || discountMinor < 0) throw new Error("Discount must be a non-negative amount");
  if (!Number.isInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 10000) throw new Error("Tax rate must be between 0% and 100%");
  const lineTotals = lines.map((l) => lineTotal(l.quantityMilli, l.unitPriceMinor));
  const subtotal = lineTotals.reduce((a, b) => a + BigInt(b), 0n);
  const discount = BigInt(discountMinor);
  if (discount > subtotal) throw new Error("Discount cannot be larger than the subtotal");
  const tax = divRound((subtotal - discount) * BigInt(taxRateBp), 10000n);
  const total = subtotal - discount + tax;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Invoice total is too large");
  return {
    lines: lineTotals,
    subtotalMinor: Number(subtotal),
    discountMinor: Number(discount),
    taxMinor: Number(tax),
    totalMinor: Number(total),
  };
}

/** Percentage text ("17", "7.5") -> basis points. */
export function parsePercentToBp(input: string | null | undefined): number | null {
  if (input === null || input === undefined || String(input).trim() === "") return 0;
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(input).trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
  return bp <= 10000 ? bp : null;
}

export function formatBpAsPercent(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100).padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

export const COMMON_CURRENCIES = ["USD", "EUR", "GBP", "ILS", "AED", "SAR", "EGP", "JOD", "CAD", "AUD", "CHF", "JPY", "INR", "TRY"];

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "check", label: "Check" },
  { value: "mobile", label: "Mobile payment" },
  { value: "other", label: "Other" },
] as const;

export function paymentMethodLabel(value: string): string {
  return PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value;
}
