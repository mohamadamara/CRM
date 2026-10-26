import { z } from "zod";
import { withTenant, type Tx } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity } from "./activity";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { dateString, optionalText, optionalUuid, parseInput, requiredText, uuid } from "@/lib/validation";
import { formatMoney, isValidCurrency, parseMoney } from "@/lib/money";
import { recalculateInvoicePayments } from "./invoices";

export const PAYMENT_METHOD_VALUES = ["cash", "card", "bank_transfer", "check", "mobile", "other"] as const;


function assertFinance(ctx: Ctx) {
  if (!can(ctx, "finance.manage")) throw forbidden("You don't have access to money records.");
}

function amountAndCurrency(ctx: Ctx, amount: string, currencyInput: string | null | undefined) {
  const currency = (currencyInput || ctx.business.defaultCurrency).toUpperCase();
  if (!isValidCurrency(currency)) throw invalid("Choose a valid currency.", { currency: "Invalid currency" });
  const minor = parseMoney(amount, currency);
  if (minor === null || minor <= 0) throw invalid("Enter an amount greater than zero, e.g. 250 or 250.50", { amount: "Invalid amount" });
  return { amountMinor: minor, currency };
}

// ------------------------------------------------------------------ income

export type IncomeRecord = {
  id: string;
  amountMinor: number;
  currency: string;
  receivedOn: string;
  category: string;
  customerId: string | null;
  customerName: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  description: string | null;
  paymentMethod: string;
  reference: string | null;
  createdByName: string | null;
  createdAt: Date;
  archivedAt: Date | null;
  archiveReason: string | null;
};

const incomeSchema = z.object({
  amount: z.string({ error: "Amount is required" }),
  currency: z.string().optional().nullable(),
  receivedOn: dateString("Date received"),
  category: requiredText(60, "Category"),
  customerId: optionalUuid,
  description: optionalText(1000, "Description"),
  paymentMethod: z.enum(PAYMENT_METHOD_VALUES).default("other"),
  reference: optionalText(120, "Reference"),
  idempotencyKey: z.string().max(100).optional().nullable(),
});

export type FinanceListParams = {
  from?: string;
  to?: string;
  q?: string;
  category?: string;
  customerId?: string;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
};

function likeOf(q: string) {
  return "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
}

export async function listIncome(ctx: Ctx, p: FinanceListParams = {}): Promise<Paged<IncomeRecord> & { totals: { currency: string; totalMinor: number }[] }> {
  assertFinance(ctx);
  const page = Math.max(1, p.page ?? 1);
  const pageSize = Math.min(p.pageSize ?? PAGE_SIZE, 50000);
  const q = (p.q ?? "").trim().slice(0, 100);
  const customerId = z.uuid().safeParse(p.customerId).success ? p.customerId! : null;
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where r.business_id = ${ctx.businessId}
      ${p.includeArchived ? tx`` : tx`and r.archived_at is null`}
      ${p.from ? tx`and r.received_on >= ${p.from}` : tx``}
      ${p.to ? tx`and r.received_on <= ${p.to}` : tx``}
      ${p.category ? tx`and r.category = ${p.category}` : tx``}
      ${customerId ? tx`and r.customer_id = ${customerId}` : tx``}
      ${q ? tx`and (r.description ilike ${likeOf(q)} or r.reference ilike ${likeOf(q)} or c.name ilike ${likeOf(q)} or i.number ilike ${likeOf(q)})` : tx``}`;
    const from = tx`from income_records r left join customers c on c.id = r.customer_id left join invoices i on i.id = r.invoice_id`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total ${from} ${where}`;
    const totals = await tx<{ currency: string; totalMinor: number }[]>`
      select r.currency, sum(r.amount_minor)::bigint as total_minor ${from} ${where} and r.archived_at is null group by r.currency order by 1`;
    const rows = await tx<IncomeRecord[]>`
      select r.*, c.name as customer_name, i.number as invoice_number, u.name as created_by_name
      ${from} left join people u on u.id = r.created_by ${where}
      order by r.received_on desc, r.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`;
    return { rows, total, page, pageSize, totals };
  });
}

async function insertIdempotent(tx: Tx, table: "income_records" | "expenses", ctx: Ctx, key: string | null | undefined, insert: () => Promise<{ id: string }[]>) {
  if (key) {
    const [existing] = await tx<{ id: string }[]>`
      select id from ${tx(table)} where business_id = ${ctx.businessId} and idempotency_key = ${key}`;
    if (existing) return { id: existing.id, duplicate: true };
  }
  const [row] = await insert();
  return { id: row.id, duplicate: false };
}

export async function createIncome(ctx: Ctx, input: unknown): Promise<{ id: string; duplicate: boolean }> {
  assertFinance(ctx);
  const data = parseInput(incomeSchema, input);
  const { amountMinor, currency } = amountAndCurrency(ctx, data.amount, data.currency);
  return withTenant(ctx, async (tx) => {
    const res = await insertIdempotent(tx, "income_records", ctx, data.idempotencyKey, () => tx<{ id: string }[]>`
      insert into income_records (business_id, amount_minor, currency, received_on, category, customer_id, description,
        payment_method, reference, idempotency_key, created_by)
      values (${ctx.businessId}, ${amountMinor}, ${currency}, ${data.receivedOn}, ${data.category}, ${data.customerId},
        ${data.description}, ${data.paymentMethod}, ${data.reference}, ${data.idempotencyKey ?? null}, ${ctx.userId})
      returning id`);
    if (!res.duplicate) {
      await logActivity(tx, ctx, {
        type: "income.recorded",
        entityType: "income",
        entityId: res.id,
        customerId: data.customerId,
        summary: `Recorded income of ${formatMoney(amountMinor, currency)}`,
        metadata: { amountMinor, currency, category: data.category },
      });
    }
    return res;
  });
}

export async function updateIncome(ctx: Ctx, id: string, input: unknown) {
  assertFinance(ctx);
  const recordId = parseInput(uuid, id);
  const data = parseInput(incomeSchema, input);
  const { amountMinor, currency } = amountAndCurrency(ctx, data.amount, data.currency);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<{ amountMinor: number; currency: string; invoiceId: string | null; archivedAt: Date | null }[]>`
      select amount_minor, currency, invoice_id, archived_at from income_records where id = ${recordId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Income record");
    if (before.archivedAt) throw new AppError("invalid_state", "Archived records can't be edited.");
    if (before.invoiceId) {
      throw new AppError("invalid_state", "This is an invoice payment. Void the payment from the invoice and record it again instead.");
    }
    await tx`
      update income_records set amount_minor = ${amountMinor}, currency = ${currency}, received_on = ${data.receivedOn},
        category = ${data.category}, customer_id = ${data.customerId}, description = ${data.description},
        payment_method = ${data.paymentMethod}, reference = ${data.reference}
      where id = ${recordId}`;
    await logActivity(tx, ctx, {
      type: "income.updated",
      entityType: "income",
      entityId: recordId,
      customerId: data.customerId,
      summary:
        before.amountMinor !== amountMinor || before.currency !== currency
          ? `Changed income from ${formatMoney(before.amountMinor, before.currency)} to ${formatMoney(amountMinor, currency)}`
          : "Updated an income record",
      metadata: { beforeMinor: before.amountMinor, afterMinor: amountMinor, currency },
    });
  });
}

export async function archiveIncome(ctx: Ctx, id: string, reason: string | null) {
  assertFinance(ctx);
  const recordId = parseInput(uuid, id);
  const why = parseInput(optionalText(300, "Reason"), reason);
  await withTenant(ctx, async (tx) => {
    const [rec] = await tx<{ amountMinor: number; currency: string; invoiceId: string | null; customerId: string | null; archivedAt: Date | null }[]>`
      select amount_minor, currency, invoice_id, customer_id, archived_at from income_records
      where id = ${recordId} and business_id = ${ctx.businessId} for update`;
    if (!rec) throw notFound("Income record");
    if (rec.archivedAt) return;
    if (rec.invoiceId) {
      // Lock the invoice before changing its payments.
      await tx`select id from invoices where id = ${rec.invoiceId} for update`;
    }
    await tx`update income_records set archived_at = now(), archived_by = ${ctx.userId}, archive_reason = ${why} where id = ${recordId}`;
    if (rec.invoiceId) await recalculateInvoicePayments(tx, rec.invoiceId);
    await logActivity(tx, ctx, {
      type: rec.invoiceId ? "payment.voided" : "income.archived",
      entityType: rec.invoiceId ? "invoice" : "income",
      entityId: rec.invoiceId ?? recordId,
      customerId: rec.customerId,
      summary: `${rec.invoiceId ? "Voided payment" : "Archived income"} of ${formatMoney(rec.amountMinor, rec.currency)}${why ? ` (${why})` : ""}`,
      metadata: { amountMinor: rec.amountMinor, currency: rec.currency },
    });
  });
}

// ------------------------------------------------------------------ expenses

export type Expense = {
  id: string;
  amountMinor: number;
  currency: string;
  spentOn: string;
  category: string;
  supplier: string | null;
  description: string | null;
  paymentMethod: string;
  projectId: string | null;
  projectName: string | null;
  createdByName: string | null;
  createdAt: Date;
  archivedAt: Date | null;
  archiveReason: string | null;
  receiptCount: number;
};

const expenseSchema = z.object({
  amount: z.string({ error: "Amount is required" }),
  currency: z.string().optional().nullable(),
  spentOn: dateString("Date"),
  category: requiredText(60, "Category"),
  supplier: optionalText(200, "Supplier"),
  description: optionalText(1000, "Description"),
  paymentMethod: z.enum(PAYMENT_METHOD_VALUES).default("other"),
  projectId: optionalUuid,
  idempotencyKey: z.string().max(100).optional().nullable(),
});

export async function listExpenses(ctx: Ctx, p: FinanceListParams = {}): Promise<Paged<Expense> & { totals: { currency: string; totalMinor: number }[] }> {
  assertFinance(ctx);
  const page = Math.max(1, p.page ?? 1);
  const pageSize = Math.min(p.pageSize ?? PAGE_SIZE, 50000);
  const q = (p.q ?? "").trim().slice(0, 100);
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where e.business_id = ${ctx.businessId}
      ${p.includeArchived ? tx`` : tx`and e.archived_at is null`}
      ${p.from ? tx`and e.spent_on >= ${p.from}` : tx``}
      ${p.to ? tx`and e.spent_on <= ${p.to}` : tx``}
      ${p.category ? tx`and e.category = ${p.category}` : tx``}
      ${q ? tx`and (e.description ilike ${likeOf(q)} or e.supplier ilike ${likeOf(q)} or e.category ilike ${likeOf(q)})` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from expenses e ${where}`;
    const totals = await tx<{ currency: string; totalMinor: number }[]>`
      select e.currency, sum(e.amount_minor)::bigint as total_minor from expenses e ${where} and e.archived_at is null group by e.currency order by 1`;
    const rows = await tx<Expense[]>`
      select e.*, p.name as project_name, u.name as created_by_name,
        (select count(*)::int from documents d where d.expense_id = e.id and d.archived_at is null) as receipt_count
      from expenses e left join projects p on p.id = e.project_id left join people u on u.id = e.created_by
      ${where}
      order by e.spent_on desc, e.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`;
    return { rows, total, page, pageSize, totals };
  });
}

export async function getExpense(ctx: Ctx, id: string) {
  assertFinance(ctx);
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<Expense[]>`
      select e.*, p.name as project_name, u.name as created_by_name, 0 as receipt_count
      from expenses e left join projects p on p.id = e.project_id left join people u on u.id = e.created_by
      where e.id = ${id} and e.business_id = ${ctx.businessId}`;
    if (!row) return null;
    const receipts = await tx<{ id: string; fileName: string; sizeBytes: number; contentType: string; createdAt: Date }[]>`
      select id, file_name, size_bytes, content_type, created_at from documents where expense_id = ${id} and archived_at is null order by created_at`;
    return { ...row, receipts };
  });
}

export async function createExpense(ctx: Ctx, input: unknown): Promise<{ id: string; duplicate: boolean }> {
  assertFinance(ctx);
  const data = parseInput(expenseSchema, input);
  const { amountMinor, currency } = amountAndCurrency(ctx, data.amount, data.currency);
  return withTenant(ctx, async (tx) => {
    const res = await insertIdempotent(tx, "expenses", ctx, data.idempotencyKey, () => tx<{ id: string }[]>`
      insert into expenses (business_id, amount_minor, currency, spent_on, category, supplier, description, payment_method,
        project_id, idempotency_key, created_by)
      values (${ctx.businessId}, ${amountMinor}, ${currency}, ${data.spentOn}, ${data.category}, ${data.supplier},
        ${data.description}, ${data.paymentMethod}, ${data.projectId}, ${data.idempotencyKey ?? null}, ${ctx.userId})
      returning id`);
    if (!res.duplicate) {
      await logActivity(tx, ctx, {
        type: "expense.recorded",
        entityType: "expense",
        entityId: res.id,
        summary: `Recorded expense of ${formatMoney(amountMinor, currency)}${data.supplier ? ` to ${data.supplier}` : ""}`,
        metadata: { amountMinor, currency, category: data.category },
      });
    }
    return res;
  });
}

export async function updateExpense(ctx: Ctx, id: string, input: unknown) {
  assertFinance(ctx);
  const expenseId = parseInput(uuid, id);
  const data = parseInput(expenseSchema, input);
  const { amountMinor, currency } = amountAndCurrency(ctx, data.amount, data.currency);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<{ amountMinor: number; currency: string; archivedAt: Date | null }[]>`
      select amount_minor, currency, archived_at from expenses where id = ${expenseId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Expense");
    if (before.archivedAt) throw new AppError("invalid_state", "Archived records can't be edited.");
    await tx`
      update expenses set amount_minor = ${amountMinor}, currency = ${currency}, spent_on = ${data.spentOn}, category = ${data.category},
        supplier = ${data.supplier}, description = ${data.description}, payment_method = ${data.paymentMethod}, project_id = ${data.projectId}
      where id = ${expenseId}`;
    await logActivity(tx, ctx, {
      type: "expense.updated",
      entityType: "expense",
      entityId: expenseId,
      summary:
        before.amountMinor !== amountMinor || before.currency !== currency
          ? `Changed expense from ${formatMoney(before.amountMinor, before.currency)} to ${formatMoney(amountMinor, currency)}`
          : "Updated an expense",
      metadata: { beforeMinor: before.amountMinor, afterMinor: amountMinor, currency },
    });
  });
}

export async function archiveExpense(ctx: Ctx, id: string, reason: string | null) {
  assertFinance(ctx);
  const expenseId = parseInput(uuid, id);
  const why = parseInput(optionalText(300, "Reason"), reason);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ amountMinor: number; currency: string }[]>`
      update expenses set archived_at = now(), archived_by = ${ctx.userId}, archive_reason = ${why}
      where id = ${expenseId} and business_id = ${ctx.businessId} and archived_at is null
      returning amount_minor, currency`;
    if (!row) throw notFound("Expense");
    await logActivity(tx, ctx, {
      type: "expense.archived",
      entityType: "expense",
      entityId: expenseId,
      summary: `Archived expense of ${formatMoney(row.amountMinor, row.currency)}${why ? ` (${why})` : ""}`,
    });
  });
}

// ------------------------------------------------------------------ summaries

export type MonthlySummary = { month: string; currency: string; incomeMinor: number; expenseMinor: number };

/**
 * Cash-basis summary: income = money actually received (income records, which include invoice payments);
 * expenses = recorded expenses. Issued-but-unpaid invoices are NOT income. Each currency is reported separately.
 */
export async function monthlySummary(ctx: Ctx, from: string, to: string): Promise<MonthlySummary[]> {
  assertFinance(ctx);
  return withTenant(ctx, (tx) => tx<MonthlySummary[]>`
    with inc as (
      select to_char(received_on, 'YYYY-MM') as month, currency, sum(amount_minor)::bigint as total
      from income_records where business_id = ${ctx.businessId} and archived_at is null
        and received_on between ${from} and ${to} group by 1, 2
    ), exp as (
      select to_char(spent_on, 'YYYY-MM') as month, currency, sum(amount_minor)::bigint as total
      from expenses where business_id = ${ctx.businessId} and archived_at is null
        and spent_on between ${from} and ${to} group by 1, 2
    )
    select coalesce(inc.month, exp.month) as month, coalesce(inc.currency, exp.currency) as currency,
      coalesce(inc.total, 0)::bigint as income_minor, coalesce(exp.total, 0)::bigint as expense_minor
    from inc full outer join exp on inc.month = exp.month and inc.currency = exp.currency
    order by 1, 2`);
}

export async function categoryBreakdown(ctx: Ctx, from: string, to: string) {
  assertFinance(ctx);
  return withTenant(ctx, (tx) => tx<{ kind: "income" | "expense"; category: string; currency: string; totalMinor: number }[]>`
    select 'income' as kind, category, currency, sum(amount_minor)::bigint as total_minor from income_records
      where business_id = ${ctx.businessId} and archived_at is null and received_on between ${from} and ${to} group by 2, 3
    union all
    select 'expense', category, currency, sum(amount_minor)::bigint from expenses
      where business_id = ${ctx.businessId} and archived_at is null and spent_on between ${from} and ${to} group by 2, 3
    order by 1, 4 desc`);
}
