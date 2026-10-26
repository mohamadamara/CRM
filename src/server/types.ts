import type { TenantCtx } from "./db";
import type { DateFormat } from "@/lib/time";

export type OperatingHours = Record<string, { open: string; close: string } | null>;

export type BusinessSettings = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  defaultCurrency: string;
  timezone: string;
  dateFormat: DateFormat;
  textDirection: "ltr" | "rtl";
  weekStartsOn: number;
  operatingHours: OperatingHours;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  defaultPaymentTermsDays: number;
  taxEnabled: boolean;
  taxName: string;
  taxRateBp: number;
  invoiceFooter: string | null;
};

/** Everything the server knows about the signed-in member for the current request. */
export type Ctx = TenantCtx & {
  userName: string;
  userEmail: string;
  business: BusinessSettings;
};

export type Paged<T> = { rows: T[]; total: number; page: number; pageSize: number };

export const PAGE_SIZE = 25;

export function pageOf(page: unknown): number {
  const n = Number(page);
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 1;
}
