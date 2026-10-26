import { z } from "zod";
import { db, withTenant } from "./db";
import type { BusinessSettings, Ctx } from "./types";
import { logActivity } from "./activity";
import { can, type Role } from "@/lib/permissions";
import { forbidden, invalid } from "@/lib/errors";
import { optionalEmail, optionalPhone, optionalText, parseInput, requiredText } from "@/lib/validation";
import { isValidCurrency, parsePercentToBp } from "@/lib/money";
import { isValidTime, isValidTimezone } from "@/lib/time";

export type MyBusiness = { id: string; name: string; role: Role };

export async function listMyBusinesses(userId: string): Promise<MyBusiness[]> {
  return db()<MyBusiness[]>`
    select b.id, b.name, m.role from memberships m join businesses b on b.id = m.business_id
    where m.user_id = ${userId} and m.status = 'active'
    order by b.name`;
}

/**
 * Builds the request context for a user in a business. Returns null when the user is not an active member,
 * so a forged business id from a cookie or URL never grants access.
 */
export async function loadCtx(user: { id: string; name: string; email: string }, businessId: string | null): Promise<Ctx | null> {
  const rows = await db()<(BusinessSettings & { role: Role; canViewFinances: boolean })[]>`
    select b.id, b.name, b.email, b.phone, b.address, b.default_currency, b.timezone, b.date_format, b.text_direction,
           b.week_starts_on, b.operating_hours, b.invoice_prefix, b.next_invoice_number, b.default_payment_terms_days,
           b.tax_enabled, b.tax_name, b.tax_rate_bp, b.invoice_footer,
           m.role, m.can_view_finances
    from memberships m join businesses b on b.id = m.business_id
    where m.user_id = ${user.id} and m.status = 'active'
      ${businessId && z.uuid().safeParse(businessId).success ? db()`and b.id = ${businessId}` : db()``}
    order by m.created_at
    limit 1`;
  const row = rows[0];
  if (!row) return null;
  const { role, canViewFinances, ...business } = row;
  return {
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    businessId: business.id,
    role,
    canViewFinances: role === "owner" || (role === "manager" && canViewFinances),
    business: { ...business, defaultCurrency: business.defaultCurrency.trim() },
  };
}

const hoursSchema = z.record(
  z.string(),
  z.union([z.null(), z.object({ open: z.string().refine(isValidTime), close: z.string().refine(isValidTime) })]),
);

const settingsSchema = z.object({
  name: requiredText(120, "Business name"),
  email: optionalEmail,
  phone: optionalPhone,
  address: optionalText(500, "Address"),
  defaultCurrency: z.string().trim().toUpperCase().refine(isValidCurrency, { error: "Choose a valid currency" }),
  timezone: z.string().trim().refine(isValidTimezone, { error: "Choose a valid timezone" }),
  dateFormat: z.enum(["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"]),
  textDirection: z.enum(["ltr", "rtl"]),
  weekStartsOn: z.coerce.number().int().min(0).max(6),
  invoicePrefix: z.string().trim().max(12, { error: "Prefix must be at most 12 characters" }),
  nextInvoiceNumber: z.coerce.number().int().min(1, { error: "Must be 1 or more" }).max(999_999_999),
  defaultPaymentTermsDays: z.coerce.number().int().min(0).max(365),
  taxEnabled: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  taxName: z.string().trim().min(1).max(30),
  taxRate: z.string().optional(),
  invoiceFooter: optionalText(1000, "Invoice footer"),
  operatingHours: hoursSchema,
});

export function parseHoursFromForm(data: Record<string, unknown>) {
  const hours: Record<string, { open: string; close: string } | null> = {};
  for (let d = 0; d < 7; d++) {
    const open = String(data[`hours_${d}_open`] ?? "");
    const close = String(data[`hours_${d}_close`] ?? "");
    const isOpen = data[`hours_${d}_enabled`] === "on";
    if (!isOpen) hours[d] = null;
    else {
      if (!isValidTime(open) || !isValidTime(close) || open >= close) {
        throw invalid("Opening hours must have an opening time before the closing time.", { [`hours_${d}`]: "Check these hours" });
      }
      hours[d] = { open, close };
    }
  }
  return hours;
}

export async function updateBusinessSettings(ctx: Ctx, input: Record<string, unknown>) {
  if (!can(ctx, "business.settings")) throw forbidden();
  const data = parseInput(settingsSchema, { ...input, operatingHours: parseHoursFromForm(input) });
  const taxRateBp = parsePercentToBp(data.taxRate ?? "0");
  if (taxRateBp === null) throw invalid("Enter the tax rate as a percentage, e.g. 17 or 7.5", { taxRate: "Invalid percentage" });
  await withTenant(ctx, async (tx) => {
    const [current] = await tx<{ nextInvoiceNumber: number; invoicePrefix: string }[]>`
      select next_invoice_number, invoice_prefix from businesses where id = ${ctx.businessId} for update`;
    if (data.nextInvoiceNumber < current.nextInvoiceNumber && data.invoicePrefix === current.invoicePrefix) {
      // Lowering the counter could re-use numbers that were already issued.
      const [clash] = await tx`
        select 1 from invoices where business_id = ${ctx.businessId}
          and number = ${data.invoicePrefix + String(data.nextInvoiceNumber)}`;
      if (clash) throw invalid("That invoice number has already been used.", { nextInvoiceNumber: "Already used" });
    }
    await tx`
      update businesses set
        name = ${data.name}, email = ${data.email}, phone = ${data.phone}, address = ${data.address},
        default_currency = ${data.defaultCurrency}, timezone = ${data.timezone}, date_format = ${data.dateFormat},
        text_direction = ${data.textDirection}, week_starts_on = ${data.weekStartsOn},
        invoice_prefix = ${data.invoicePrefix}, next_invoice_number = ${data.nextInvoiceNumber},
        default_payment_terms_days = ${data.defaultPaymentTermsDays},
        tax_enabled = ${data.taxEnabled}, tax_name = ${data.taxName}, tax_rate_bp = ${taxRateBp},
        invoice_footer = ${data.invoiceFooter}, operating_hours = ${tx.json(data.operatingHours)}
      where id = ${ctx.businessId}`;
    await logActivity(tx, ctx, {
      type: "business.settings_updated",
      entityType: "business",
      entityId: ctx.businessId,
      summary: "Updated business settings",
    });
  });
}
