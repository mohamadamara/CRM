import { z } from "zod";
import { withTenant, type Tx } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity, listActivity, type ActivityRow } from "./activity";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { dateString, optionalText, optionalUuid, parseInput, uuid } from "@/lib/validation";
import { computeInvoiceTotals, formatMoney, isValidCurrency, parseMoney, parsePercentToBp, parseQuantity } from "@/lib/money";
import { addDays, todayIn } from "@/lib/time";

export const INVOICE_STATUSES = ["draft", "issued", "partially_paid", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export type DisplayStatus = InvoiceStatus | "overdue";
export const INVOICE_STATUS_LABELS: Record<DisplayStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  partially_paid: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};

/** "Overdue" is not stored: an issued or partially paid invoice past its due date is shown as overdue. */
export function displayStatus(status: InvoiceStatus, dueDate: string, today: string): DisplayStatus {
  return (status === "issued" || status === "partially_paid") && dueDate < today ? "overdue" : status;
}

export type InvoiceSummary = {
  id: string;
  number: string | null;
  customerId: string;
  customerName: string;
  projectId: string | null;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  currency: string;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  createdAt: Date;
};

export type InvoiceItem = {
  id: string;
  position: number;
  description: string;
  quantityMilli: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
};

export type Payment = {
  id: string;
  amountMinor: number;
  receivedOn: string;
  paymentMethod: string;
  reference: string | null;
  createdByName: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
};

export type InvoiceDetail = InvoiceSummary & {
  customerEmail: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  customerCompany: string | null;
  projectName: string | null;
  subtotalMinor: number;
  discountMinor: number;
  taxName: string | null;
  taxRateBp: number;
  taxMinor: number;
  notes: string | null;
  issuedAt: Date | null;
  voidedAt: Date | null;
  voidReason: string | null;
  items: InvoiceItem[];
  payments: Payment[];
  activity: ActivityRow[];
};

function assertFinance(ctx: Ctx) {
  if (!can(ctx, "finance.manage")) throw forbidden("You don't have access to invoices.");
}

export async function listInvoices(
  ctx: Ctx,
  p: { status?: string; q?: string; customerId?: string; from?: string; to?: string; page?: number; pageSize?: number } = {},
): Promise<Paged<InvoiceSummary>> {
  assertFinance(ctx);
  const today = todayIn(ctx.business.timezone);
  const page = Math.max(1, p.page ?? 1);
  const pageSize = Math.min(p.pageSize ?? PAGE_SIZE, 50000);
  const q = (p.q ?? "").trim().slice(0, 100);
  const customerId = z.uuid().safeParse(p.customerId).success ? p.customerId! : null;
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where i.business_id = ${ctx.businessId}
      ${p.status === "overdue" ? tx`and i.status in ('issued', 'partially_paid') and i.due_date < ${today}` : tx``}
      ${p.status === "unpaid" ? tx`and i.status in ('issued', 'partially_paid')` : tx``}
      ${p.status && INVOICE_STATUSES.includes(p.status as InvoiceStatus) ? tx`and i.status = ${p.status}` : tx``}
      ${customerId ? tx`and i.customer_id = ${customerId}` : tx``}
      ${p.from ? tx`and i.issue_date >= ${p.from}` : tx``}
      ${p.to ? tx`and i.issue_date <= ${p.to}` : tx``}
      ${q ? tx`and (i.number ilike ${"%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"} or c.name ilike ${"%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"})` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`
      select count(*)::int as total from invoices i join customers c on c.id = i.customer_id ${where}`;
    const rows = await tx<InvoiceSummary[]>`
      select i.id, i.number, i.customer_id, c.name as customer_name, i.project_id, i.status, i.issue_date, i.due_date, i.currency,
        i.total_minor, i.amount_paid_minor, (i.total_minor - i.amount_paid_minor) as balance_minor, i.created_at
      from invoices i join customers c on c.id = i.customer_id
      ${where}
      order by (i.status = 'draft') desc, i.issue_date desc, i.created_at desc
      limit ${pageSize} offset ${(page - 1) * pageSize}`;
    return { rows, total, page, pageSize };
  });
}

export async function getInvoice(ctx: Ctx, id: string): Promise<InvoiceDetail | null> {
  assertFinance(ctx);
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [inv] = await tx<InvoiceDetail[]>`
      select i.*, (i.total_minor - i.amount_paid_minor) as balance_minor, c.name as customer_name, c.email as customer_email,
        c.phone as customer_phone, c.address as customer_address, c.company as customer_company, p.name as project_name
      from invoices i join customers c on c.id = i.customer_id left join projects p on p.id = i.project_id
      where i.id = ${id} and i.business_id = ${ctx.businessId}`;
    if (!inv) return null;
    const [items, payments, activity] = await Promise.all([
      tx<InvoiceItem[]>`select * from invoice_items where invoice_id = ${id} order by position`,
      tx<Payment[]>`
        select r.id, r.amount_minor, r.received_on, r.payment_method, r.reference, r.archived_at, r.archive_reason, u.name as created_by_name
        from income_records r left join people u on u.id = r.created_by
        where r.invoice_id = ${id} and r.business_id = ${ctx.businessId} order by r.received_on, r.created_at`,
      listActivity(tx, { entityType: "invoice", entityId: id, limit: 50 }),
    ]);
    return { ...inv, currency: inv.currency.trim(), items, payments, activity };
  });
}

const itemSchema = z.object({
  description: z.string().trim().min(1, { error: "Describe each line" }).max(500),
  quantity: z.string(),
  unitPrice: z.string(),
});

const draftSchema = z.object({
  customerId: uuid,
  projectId: optionalUuid,
  issueDate: dateString("Issue date"),
  dueDate: dateString("Due date"),
  currency: z.string().trim().toUpperCase(),
  discount: z.string().optional().nullable(),
  taxRate: z.string().optional().nullable(),
  notes: optionalText(5000, "Notes"),
  items: z.array(itemSchema).min(1, { error: "Add at least one line item" }).max(100, { error: "At most 100 lines" }),
});

export type DraftInput = z.input<typeof draftSchema>;

function parseDraft(ctx: Ctx, input: unknown) {
  const data = parseInput(draftSchema, input);
  if (!isValidCurrency(data.currency)) throw invalid("Choose a valid currency.", { currency: "Invalid currency" });
  if (data.dueDate < data.issueDate) throw invalid("The due date can't be before the issue date.", { dueDate: "Before issue date" });
  const fieldErrors: Record<string, string> = {};
  const lines = data.items.map((item, i) => {
    const quantityMilli = parseQuantity(item.quantity);
    const unitPriceMinor = parseMoney(item.unitPrice, data.currency);
    if (quantityMilli === null) fieldErrors[`items.${i}.quantity`] = "Enter a quantity greater than 0 (up to 3 decimals)";
    if (unitPriceMinor === null) fieldErrors[`items.${i}.unitPrice`] = "Enter a valid price";
    return { description: item.description, quantityMilli: quantityMilli ?? 0, unitPriceMinor: unitPriceMinor ?? 0 };
  });
  const discountMinor = data.discount && data.discount.trim() ? parseMoney(data.discount, data.currency) : 0;
  if (discountMinor === null) fieldErrors.discount = "Enter a valid discount amount";
  const taxRateBp = ctx.business.taxEnabled ? parsePercentToBp(data.taxRate ?? String(ctx.business.taxRateBp / 100)) : 0;
  if (taxRateBp === null) fieldErrors.taxRate = "Enter a percentage between 0 and 100";
  if (Object.keys(fieldErrors).length) throw invalid(Object.values(fieldErrors)[0], fieldErrors);
  let totals;
  try {
    totals = computeInvoiceTotals(lines, discountMinor!, taxRateBp!);
  } catch (err) {
    throw invalid((err as Error).message, { discount: (err as Error).message });
  }
  return { ...data, lines, totals, taxRateBp: taxRateBp! };
}

async function writeItems(tx: Tx, ctx: Ctx, invoiceId: string, draft: ReturnType<typeof parseDraft>) {
  await tx`delete from invoice_items where invoice_id = ${invoiceId} and business_id = ${ctx.businessId}`;
  const rows = draft.lines.map((l, i) => ({
    business_id: ctx.businessId,
    invoice_id: invoiceId,
    position: i + 1,
    description: l.description,
    quantity_milli: l.quantityMilli,
    unit_price_minor: l.unitPriceMinor,
    line_total_minor: draft.totals.lines[i],
  }));
  await tx`insert into invoice_items ${tx(rows as never, "business_id", "invoice_id", "position", "description", "quantity_milli", "unit_price_minor", "line_total_minor")}`;
}

export async function createInvoiceDraft(ctx: Ctx, input: unknown): Promise<string> {
  assertFinance(ctx);
  const draft = parseDraft(ctx, input);
  return withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ id: string }[]>`
      insert into invoices (business_id, customer_id, project_id, status, issue_date, due_date, currency, subtotal_minor, discount_minor,
        tax_name, tax_rate_bp, tax_minor, total_minor, notes, created_by)
      values (${ctx.businessId}, ${draft.customerId}, ${draft.projectId}, 'draft', ${draft.issueDate}, ${draft.dueDate}, ${draft.currency},
        ${draft.totals.subtotalMinor}, ${draft.totals.discountMinor}, ${ctx.business.taxEnabled ? ctx.business.taxName : null},
        ${draft.taxRateBp}, ${draft.totals.taxMinor}, ${draft.totals.totalMinor}, ${draft.notes}, ${ctx.userId})
      returning id`;
    await writeItems(tx, ctx, inv.id, draft);
    await logActivity(tx, ctx, {
      type: "invoice.drafted",
      entityType: "invoice",
      entityId: inv.id,
      customerId: draft.customerId,
      summary: `Drafted an invoice for ${formatMoney(draft.totals.totalMinor, draft.currency)}`,
    });
    return inv.id;
  });
}

export async function updateInvoiceDraft(ctx: Ctx, id: string, input: unknown) {
  assertFinance(ctx);
  const invoiceId = parseInput(uuid, id);
  const draft = parseDraft(ctx, input);
  await withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ status: InvoiceStatus }[]>`
      select status from invoices where id = ${invoiceId} and business_id = ${ctx.businessId} for update`;
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "draft") throw new AppError("invalid_state", "Only draft invoices can be edited.");
    await tx`
      update invoices set customer_id = ${draft.customerId}, project_id = ${draft.projectId}, issue_date = ${draft.issueDate},
        due_date = ${draft.dueDate}, currency = ${draft.currency}, subtotal_minor = ${draft.totals.subtotalMinor},
        discount_minor = ${draft.totals.discountMinor}, tax_rate_bp = ${draft.taxRateBp}, tax_minor = ${draft.totals.taxMinor},
        tax_name = ${ctx.business.taxEnabled ? ctx.business.taxName : null},
        total_minor = ${draft.totals.totalMinor}, notes = ${draft.notes}
      where id = ${invoiceId}`;
    await writeItems(tx, ctx, invoiceId, draft);
  });
}

export async function discardInvoiceDraft(ctx: Ctx, id: string) {
  assertFinance(ctx);
  const invoiceId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ status: InvoiceStatus; customerId: string }[]>`
      select status, customer_id from invoices where id = ${invoiceId} and business_id = ${ctx.businessId} for update`;
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "draft") throw new AppError("invalid_state", "Issued invoices can't be deleted. Void it instead.");
    await tx`delete from invoices where id = ${invoiceId}`;
    await logActivity(tx, ctx, {
      type: "invoice.discarded",
      entityType: "invoice",
      entityId: invoiceId,
      customerId: inv.customerId,
      summary: "Deleted a draft invoice",
    });
  });
}

/** Issuing freezes the invoice and gives it the next number. It does NOT record any money as received. */
export async function issueInvoice(ctx: Ctx, id: string): Promise<string> {
  assertFinance(ctx);
  const invoiceId = parseInput(uuid, id);
  return withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ status: InvoiceStatus; totalMinor: number; currency: string; customerId: string }[]>`
      select status, total_minor, currency, customer_id from invoices where id = ${invoiceId} and business_id = ${ctx.businessId} for update`;
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "draft") throw new AppError("invalid_state", "This invoice has already been issued.");
    const [{ count }] = await tx<{ count: number }[]>`select count(*)::int as count from invoice_items where invoice_id = ${invoiceId}`;
    if (count === 0) throw new AppError("invalid_state", "Add at least one line before issuing.");
    if (inv.totalMinor <= 0) throw new AppError("invalid_state", "The invoice total must be greater than zero.");
    const [{ number }] = await tx<{ number: string }[]>`select app.allocate_invoice_number(${ctx.businessId}) as number`;
    await tx`update invoices set status = 'issued', number = ${number}, issued_at = now() where id = ${invoiceId}`;
    await logActivity(tx, ctx, {
      type: "invoice.issued",
      entityType: "invoice",
      entityId: invoiceId,
      customerId: inv.customerId,
      summary: `Issued invoice ${number} for ${formatMoney(inv.totalMinor, inv.currency.trim())}`,
      metadata: { number, totalMinor: inv.totalMinor, currency: inv.currency.trim() },
    });
    return number;
  });
}

export async function voidInvoice(ctx: Ctx, id: string, reasonInput: string) {
  assertFinance(ctx);
  const invoiceId = parseInput(uuid, id);
  const reason = parseInput(z.string().trim().min(3, { error: "Explain briefly why the invoice is void" }).max(300), reasonInput);
  await withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ status: InvoiceStatus; number: string | null; amountPaidMinor: number; customerId: string }[]>`
      select status, number, amount_paid_minor, customer_id from invoices where id = ${invoiceId} and business_id = ${ctx.businessId} for update`;
    if (!inv) throw notFound("Invoice");
    if (inv.status === "draft") throw new AppError("invalid_state", "Drafts can simply be deleted.");
    if (inv.status === "void") return;
    if (inv.amountPaidMinor > 0) {
      throw new AppError("invalid_state", "This invoice has payments. Void those payments first, then void the invoice.");
    }
    await tx`update invoices set status = 'void', voided_at = now(), void_reason = ${reason} where id = ${invoiceId}`;
    await logActivity(tx, ctx, {
      type: "invoice.voided",
      entityType: "invoice",
      entityId: invoiceId,
      customerId: inv.customerId,
      summary: `Voided invoice ${inv.number}: ${reason}`,
    });
  });
}

/** Recomputes amount paid and status from the invoice's (non-archived) payments. Caller must hold the invoice lock. */
export async function recalculateInvoicePayments(tx: Tx, invoiceId: string) {
  await tx`
    update invoices i set
      amount_paid_minor = p.paid,
      status = case when p.paid = 0 then 'issued' when p.paid >= i.total_minor then 'paid' else 'partially_paid' end
    from (select coalesce(sum(amount_minor), 0)::bigint as paid from income_records
          where invoice_id = ${invoiceId} and archived_at is null) p
    where i.id = ${invoiceId} and i.status in ('issued', 'partially_paid', 'paid')`;
}

const paymentSchema = z.object({
  amount: z.string({ error: "Amount is required" }),
  receivedOn: dateString("Payment date"),
  paymentMethod: z.enum(["cash", "card", "bank_transfer", "check", "mobile", "other"]).default("other"),
  reference: optionalText(120, "Reference"),
  idempotencyKey: z.string().min(8).max(100, { error: "Invalid form token" }),
});

export type PaymentOutcome = { incomeId: string; duplicate: boolean; status: InvoiceStatus; balanceMinor: number };

/**
 * Records money actually received against an invoice.
 *  - the invoice row is locked, so two simultaneous payments can't both pass the balance check
 *  - the amount must be > 0 and <= the remaining balance
 *  - the idempotency key makes a double-clicked/resubmitted form record the payment only once
 *  - the payment is stored as an income record (the single ledger of received money), so it is never counted twice
 */
export async function recordPayment(ctx: Ctx, id: string, input: unknown): Promise<PaymentOutcome> {
  assertFinance(ctx);
  const invoiceId = parseInput(uuid, id);
  const data = parseInput(paymentSchema, input);
  return withTenant(ctx, async (tx) => {
    const [inv] = await tx<{ status: InvoiceStatus; number: string | null; currency: string; totalMinor: number; amountPaidMinor: number; customerId: string; issueDate: string }[]>`
      select status, number, currency, total_minor, amount_paid_minor, customer_id, issue_date
      from invoices where id = ${invoiceId} and business_id = ${ctx.businessId} for update`;
    if (!inv) throw notFound("Invoice");
    const currency = inv.currency.trim();
    const [existing] = await tx<{ id: string }[]>`
      select id from income_records where business_id = ${ctx.businessId} and idempotency_key = ${data.idempotencyKey}`;
    if (existing) {
      return { incomeId: existing.id, duplicate: true, status: inv.status, balanceMinor: inv.totalMinor - inv.amountPaidMinor };
    }
    if (inv.status === "draft") throw new AppError("invalid_state", "Issue the invoice before recording a payment.");
    if (inv.status === "void") throw new AppError("invalid_state", "This invoice is void.");
    if (inv.status === "paid") throw new AppError("invalid_state", "This invoice is already fully paid.");
    const amountMinor = parseMoney(data.amount, currency);
    const balance = inv.totalMinor - inv.amountPaidMinor;
    if (amountMinor === null || amountMinor <= 0) throw invalid("Enter an amount greater than zero.", { amount: "Invalid amount" });
    if (amountMinor > balance) {
      throw invalid(`The payment can't be more than the balance due (${formatMoney(balance, currency)}).`, { amount: "More than the balance due" });
    }
    if (data.receivedOn < inv.issueDate) throw invalid("The payment date can't be before the invoice date.", { receivedOn: "Before invoice date" });
    const [rec] = await tx<{ id: string }[]>`
      insert into income_records (business_id, amount_minor, currency, received_on, category, customer_id, invoice_id,
        description, payment_method, reference, idempotency_key, created_by)
      values (${ctx.businessId}, ${amountMinor}, ${currency}, ${data.receivedOn}, 'Invoice payment', ${inv.customerId}, ${invoiceId},
        ${`Payment for invoice ${inv.number}`}, ${data.paymentMethod}, ${data.reference}, ${data.idempotencyKey}, ${ctx.userId})
      returning id`;
    await recalculateInvoicePayments(tx, invoiceId);
    const [after] = await tx<{ status: InvoiceStatus; balanceMinor: number }[]>`
      select status, total_minor - amount_paid_minor as balance_minor from invoices where id = ${invoiceId}`;
    await logActivity(tx, ctx, {
      type: "payment.recorded",
      entityType: "invoice",
      entityId: invoiceId,
      customerId: inv.customerId,
      summary: `Received ${formatMoney(amountMinor, currency)} for invoice ${inv.number}${after.status === "paid" ? " — paid in full" : ""}`,
      metadata: { amountMinor, currency, method: data.paymentMethod },
    });
    return { incomeId: rec.id, duplicate: false, status: after.status, balanceMinor: after.balanceMinor };
  });
}

export function defaultInvoiceDates(ctx: Ctx) {
  const today = todayIn(ctx.business.timezone);
  return { issueDate: today, dueDate: addDays(today, ctx.business.defaultPaymentTermsDays) };
}
