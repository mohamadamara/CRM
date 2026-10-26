import { z } from "zod";
import { withTenant, type Tx } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity, listActivity, type ActivityRow } from "./activity";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { optionalEmail, optionalPhone, optionalText, parseInput, PHONE_RE, requiredText, tagsField, uuid } from "@/lib/validation";
import { parseCsv } from "@/lib/csv";

export const CUSTOMER_STATUSES = ["lead", "active", "inactive"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

export type Customer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  address: string | null;
  status: CustomerStatus;
  tags: string[];
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  archivedAt: Date | null;
};

const customerSchema = z.object({
  name: requiredText(200, "Name"),
  phone: optionalPhone,
  email: optionalEmail,
  company: optionalText(200, "Company"),
  address: optionalText(500, "Address"),
  status: z.enum(CUSTOMER_STATUSES, { error: "Choose a status" }).default("active"),
  tags: tagsField.default([]),
  notes: optionalText(10000, "Notes"),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export type CustomerListParams = {
  q?: string;
  status?: string;
  tag?: string;
  archived?: boolean;
  sort?: string;
  page?: number;
};

const SORTS: Record<string, string> = {
  name: "lower(c.name) asc",
  recent: "c.created_at desc",
  activity: "c.last_activity_at desc",
};

function searchCondition(tx: Tx, q: string) {
  const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
  const digits = q.replace(/\D/g, "");
  return tx`and (c.name ilike ${like} or c.email ilike ${like} or c.company ilike ${like}
    ${digits.length >= 3 ? tx`or c.phone_digits like ${"%" + digits + "%"}` : tx``})`;
}

export async function listCustomers(ctx: Ctx, params: CustomerListParams = {}): Promise<Paged<Customer & { openTasks: number; balanceMinor: number | null }>> {
  const page = Math.max(1, params.page ?? 1);
  const q = (params.q ?? "").trim().slice(0, 100);
  const status = CUSTOMER_STATUSES.includes(params.status as CustomerStatus) ? params.status : null;
  const tag = params.tag?.trim().toLowerCase().slice(0, 40) || null;
  const order = SORTS[params.sort ?? "name"] ?? SORTS.name;
  const finance = can(ctx, "finance.view");
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where c.business_id = ${ctx.businessId}
        ${params.archived ? tx`and c.archived_at is not null` : tx`and c.archived_at is null`}
        ${q ? searchCondition(tx, q) : tx``}
        ${status ? tx`and c.status = ${status}` : tx``}
        ${tag ? tx`and ${tag} = any(c.tags)` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from customers c ${where}`;
    const rows = await tx<(Customer & { openTasks: number; balanceMinor: number | null })[]>`
      select c.*,
        (select count(*)::int from tasks t where t.business_id = c.business_id and t.customer_id = c.id
           and t.status <> 'completed' and t.archived_at is null) as open_tasks,
        ${finance
          ? tx`(select sum(i.total_minor - i.amount_paid_minor)::bigint from invoices i where i.business_id = c.business_id
                and i.customer_id = c.id and i.status in ('issued', 'partially_paid') and i.currency = ${ctx.business.defaultCurrency})`
          : tx`null::bigint`} as balance_minor
      from customers c ${where}
      order by ${tx.unsafe(order)}, c.id
      limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
    return { rows, total, page, pageSize: PAGE_SIZE };
  });
}

export async function listCustomerTags(ctx: Ctx): Promise<string[]> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx<{ tag: string }[]>`
      select distinct unnest(tags) as tag from customers where business_id = ${ctx.businessId} and archived_at is null order by 1 limit 200`;
    return rows.map((r) => r.tag);
  });
}

export async function getCustomer(ctx: Ctx, id: string): Promise<Customer | null> {
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<Customer[]>`select * from customers where id = ${id} and business_id = ${ctx.businessId}`;
    return row ?? null;
  });
}

export type DuplicateMatch = { id: string; name: string; reason: string };

async function findDuplicatesTx(tx: Tx, ctx: Ctx, c: { name: string; email: string | null; phone: string | null }, excludeId?: string) {
  const digits = c.phone ? c.phone.replace(/\D/g, "") : null;
  const rows = await tx<{ id: string; name: string; email: string | null; phoneDigits: string | null }[]>`
    select id, name, email, phone_digits from customers
    where business_id = ${ctx.businessId} and archived_at is null
      ${excludeId ? tx`and id <> ${excludeId}` : tx``}
      and (lower(name) = lower(${c.name})
        ${c.email ? tx`or email = ${c.email}` : tx``}
        ${digits && digits.length >= 6 ? tx`or phone_digits = ${digits}` : tx``})
    limit 5`;
  return rows.map<DuplicateMatch>((r) => ({
    id: r.id,
    name: r.name,
    reason: c.email && r.email === c.email ? "same email" : digits && r.phoneDigits === digits ? "same phone" : "same name",
  }));
}

export async function findPossibleDuplicates(ctx: Ctx, input: { name: string; email?: string | null; phone?: string | null }, excludeId?: string) {
  if (!can(ctx, "customers.manage")) return [];
  const name = String(input.name ?? "").trim();
  if (!name && !input.email && !input.phone) return [];
  return withTenant(ctx, (tx) =>
    findDuplicatesTx(tx, ctx, { name, email: input.email?.trim().toLowerCase() || null, phone: input.phone?.trim() || null }, excludeId),
  );
}

export async function createCustomer(ctx: Ctx, input: unknown, opts: { allowDuplicate?: boolean } = {}) {
  if (!can(ctx, "customers.manage")) throw forbidden();
  const data = parseInput(customerSchema, input);
  return withTenant(ctx, async (tx) => {
    if (!opts.allowDuplicate) {
      const dupes = await findDuplicatesTx(tx, ctx, data);
      if (dupes.length) {
        throw new AppError("conflict", `This may be a duplicate of ${dupes[0].name} (${dupes[0].reason}).`, {
          _duplicate: dupes[0].id,
        });
      }
    }
    const [row] = await tx<{ id: string }[]>`
      insert into customers (business_id, name, phone, email, company, address, status, tags, notes, created_by)
      values (${ctx.businessId}, ${data.name}, ${data.phone}, ${data.email}, ${data.company}, ${data.address},
              ${data.status}, ${data.tags}, ${data.notes}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: "customer.created",
      entityType: "customer",
      entityId: row.id,
      customerId: row.id,
      summary: `Added customer ${data.name}`,
    });
    return row.id;
  });
}

export async function updateCustomer(ctx: Ctx, id: string, input: unknown) {
  if (!can(ctx, "customers.manage")) throw forbidden();
  const customerId = parseInput(uuid, id);
  const data = parseInput(customerSchema, input);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Customer[]>`select * from customers where id = ${customerId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Customer");
    await tx`
      update customers set name = ${data.name}, phone = ${data.phone}, email = ${data.email}, company = ${data.company},
        address = ${data.address}, status = ${data.status}, tags = ${data.tags}, notes = ${data.notes}
      where id = ${customerId}`;
    const changed = (["name", "phone", "email", "company", "address", "status", "notes"] as const).filter(
      (k) => (before[k] ?? null) !== (data[k] ?? null),
    );
    if (before.tags.join(",") !== data.tags.join(",")) changed.push("tags" as never);
    if (changed.length) {
      await logActivity(tx, ctx, {
        type: before.status !== data.status ? "customer.status_changed" : "customer.updated",
        entityType: "customer",
        entityId: customerId,
        customerId,
        summary: before.status !== data.status ? `Changed ${data.name} to ${data.status}` : `Updated ${changed.join(", ")} for ${data.name}`,
        metadata: { fields: changed.join(",") },
      });
    }
  });
}

export async function setCustomerArchived(ctx: Ctx, id: string, archived: boolean) {
  if (!can(ctx, "customers.manage")) throw forbidden();
  const customerId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ name: string }[]>`
      update customers set archived_at = ${archived ? tx`now()` : null}
      where id = ${customerId} and business_id = ${ctx.businessId} returning name`;
    if (!row) throw notFound("Customer");
    await logActivity(tx, ctx, {
      type: archived ? "customer.archived" : "customer.restored",
      entityType: "customer",
      entityId: customerId,
      customerId,
      summary: archived ? `Archived ${row.name}` : `Restored ${row.name}`,
    });
  });
}

export type CustomerOverview = {
  customer: Customer;
  tasks: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    dueDate: string | null;
    assigneeId: string | null;
    assigneeName: string | null;
    customerId: string | null;
    customerName: string | null;
    projectId: string | null;
    projectName: string | null;
    createdBy: string;
  }[];
  appointments: { id: string; title: string; startsAt: Date; endsAt: Date; status: string; employeeName: string | null }[];
  projects: { id: string; name: string; status: string; dueDate: string | null; totalTasks: number; doneTasks: number }[];
  invoices: { id: string; number: string | null; status: string; dueDate: string; currency: string; totalMinor: number; amountPaidMinor: number }[] | null;
  documents: { id: string; fileName: string; sizeBytes: number; contentType: string; createdAt: Date }[];
  timeline: ActivityRow[];
};

export async function getCustomerOverview(ctx: Ctx, id: string): Promise<CustomerOverview | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const finance = can(ctx, "finance.view");
  return withTenant(ctx, async (tx) => {
    const [customer] = await tx<Customer[]>`select * from customers where id = ${id} and business_id = ${ctx.businessId}`;
    if (!customer) return null;
    const [tasks, appointments, projects, invoices, documents, timeline] = await Promise.all([
      tx<CustomerOverview["tasks"]>`
        select t.id, t.title, t.description, t.status, t.priority, t.due_date, t.assignee_id, p.name as assignee_name,
          t.customer_id, null::text as customer_name, t.project_id, pr.name as project_name, t.created_by
        from tasks t left join people p on p.id = t.assignee_id left join projects pr on pr.id = t.project_id
        where t.business_id = ${ctx.businessId} and t.customer_id = ${id} and t.archived_at is null
        order by (t.status = 'completed'), t.due_date nulls last, t.created_at desc limit 50`,
      tx<CustomerOverview["appointments"]>`
        select a.id, a.title, a.starts_at, a.ends_at, a.status, p.name as employee_name
        from appointments a left join people p on p.id = a.employee_id
        where a.business_id = ${ctx.businessId} and a.customer_id = ${id}
        order by a.starts_at desc limit 30`,
      tx<CustomerOverview["projects"]>`
        select pr.id, pr.name, pr.status, pr.due_date,
          (select count(*)::int from tasks t where t.project_id = pr.id and t.archived_at is null) as total_tasks,
          (select count(*)::int from tasks t where t.project_id = pr.id and t.archived_at is null and t.status = 'completed') as done_tasks
        from projects pr where pr.business_id = ${ctx.businessId} and pr.customer_id = ${id} and pr.archived_at is null
        order by pr.created_at desc limit 30`,
      finance
        ? tx<NonNullable<CustomerOverview["invoices"]>>`
            select id, number, status, due_date, currency, total_minor, amount_paid_minor from invoices
            where business_id = ${ctx.businessId} and customer_id = ${id} order by issue_date desc, created_at desc limit 30`
        : Promise.resolve(null),
      tx<CustomerOverview["documents"]>`
        select id, file_name, size_bytes, content_type, created_at from documents
        where business_id = ${ctx.businessId} and customer_id = ${id} and archived_at is null
        order by created_at desc limit 30`,
      listActivity(tx, { customerId: id, limit: 50 }),
    ]);
    return { customer, tasks, appointments, projects, invoices, documents, timeline };
  });
}

// ------------------------------------------------------------------ CSV import

export const IMPORT_FIELDS = ["name", "phone", "email", "company", "address", "status", "tags", "notes"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ImportMapping = Partial<Record<ImportField, number>>; // field -> column index

const HEADER_SYNONYMS: Record<ImportField, string[]> = {
  name: ["name", "full name", "customer", "customer name", "client", "client name", "contact", "שם", "اسم", "الاسم"],
  phone: ["phone", "phone number", "mobile", "cell", "telephone", "tel", "טלפון", "נייד", "هاتف", "جوال", "رقم الهاتف"],
  email: ["email", "e-mail", "email address", "mail", "אימייל", "דוא\"ל", "بريد", "البريد الإلكتروني"],
  company: ["company", "business", "organization", "organisation", "חברה", "شركة"],
  address: ["address", "street", "location", "כתובת", "عنوان", "العنوان"],
  status: ["status", "state", "סטטוס", "الحالة"],
  tags: ["tags", "tag", "labels", "category", "group", "תגיות", "وسوم"],
  notes: ["notes", "note", "comments", "comment", "remarks", "description", "הערות", "ملاحظات"],
};

export function guessMapping(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  // Compare without spaces, dashes or underscores so "E-mail", "e_mail" and "Email" all match.
  const squash = (v: string) => v.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/[_-]+/g, " "));
  for (const field of IMPORT_FIELDS) {
    const synonyms = HEADER_SYNONYMS[field].map(squash);
    const idx = normalized.findIndex((h) => synonyms.includes(squash(h)));
    if (idx >= 0 && !Object.values(mapping).includes(idx)) mapping[field] = idx;
  }
  if (mapping.name === undefined) {
    const first = normalized.findIndex((h) => h.includes("name"));
    if (first >= 0) mapping.name = first;
  }
  return mapping;
}

export type ImportRowResult = {
  line: number; // 1-based line in the file, including the header row
  values: Record<ImportField, string>;
  errors: string[];
  duplicateOf: string | null; // name of the existing/earlier customer
};

export type ImportPreview = {
  headers: string[];
  mapping: ImportMapping;
  rows: ImportRowResult[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
};

function normaliseStatus(v: string): CustomerStatus | null {
  const s = v.trim().toLowerCase();
  if (!s) return "active";
  if (["lead", "prospect", "potential", "new"].includes(s)) return "lead";
  if (["active", "customer", "current", "yes"].includes(s)) return "active";
  if (["inactive", "former", "past", "no", "archived"].includes(s)) return "inactive";
  return null;
}

export async function previewCustomerImport(ctx: Ctx, csvText: string, mappingInput?: ImportMapping): Promise<ImportPreview> {
  if (!can(ctx, "customers.import")) throw forbidden();
  if (csvText.length > 5_000_000) throw invalid("The file is too large. Import at most 5 MB at a time.");
  let parsed;
  try {
    parsed = parseCsv(csvText, 5000);
  } catch (err) {
    throw invalid((err as Error).message);
  }
  if (parsed.headers.length === 0) throw invalid("The file is empty.");
  const mapping = mappingInput ?? guessMapping(parsed.headers);
  for (const [field, idx] of Object.entries(mapping)) {
    if (idx !== undefined && (idx < 0 || idx >= parsed.headers.length)) delete mapping[field as ImportField];
  }
  if (mapping.name === undefined) {
    return {
      headers: parsed.headers,
      mapping,
      rows: [],
      validCount: 0,
      errorCount: 0,
      duplicateCount: 0,
    };
  }

  const existing = await withTenant(ctx, (tx) => tx<{ name: string; email: string | null; phoneDigits: string | null }[]>`
    select name, email, phone_digits from customers where business_id = ${ctx.businessId} and archived_at is null`);
  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const c of existing) {
    if (c.email) byEmail.set(c.email, c.name);
    if (c.phoneDigits) byPhone.set(c.phoneDigits, c.name);
    byName.set(c.name.toLowerCase(), c.name);
  }

  const rows: ImportRowResult[] = parsed.rows.map((cells, i) => {
    const values = Object.fromEntries(
      IMPORT_FIELDS.map((f) => [f, mapping[f] !== undefined ? (cells[mapping[f]!] ?? "").trim() : ""]),
    ) as Record<ImportField, string>;
    const errors: string[] = [];
    if (!values.name) errors.push("Name is missing");
    if (values.name.length > 200) errors.push("Name is too long");
    if (values.email && !z.email().safeParse(values.email.toLowerCase()).success) errors.push(`"${values.email}" is not a valid email`);
    if (values.phone && !(PHONE_RE.test(values.phone) && values.phone.replace(/\D/g, "").length >= 6)) {
      errors.push(`"${values.phone}" is not a valid phone number`);
    }
    if (normaliseStatus(values.status) === null) errors.push(`Unknown status "${values.status}" (use lead, active or inactive)`);
    if (values.notes.length > 10000) errors.push("Notes are too long");
    if (values.address.length > 500) errors.push("Address is too long");
    let duplicateOf: string | null = null;
    const email = values.email.toLowerCase();
    const digits = values.phone.replace(/\D/g, "");
    if (email && byEmail.has(email)) duplicateOf = byEmail.get(email)!;
    else if (digits.length >= 6 && byPhone.has(digits)) duplicateOf = byPhone.get(digits)!;
    else if (values.name && byName.has(values.name.toLowerCase())) duplicateOf = byName.get(values.name.toLowerCase())!;
    if (errors.length === 0) {
      // Later rows in the same file that repeat this one are duplicates too.
      if (email) byEmail.set(email, values.name);
      if (digits.length >= 6) byPhone.set(digits, values.name);
      byName.set(values.name.toLowerCase(), values.name);
    }
    return { line: i + 2, values, errors, duplicateOf };
  });

  return {
    headers: parsed.headers,
    mapping,
    rows,
    validCount: rows.filter((r) => r.errors.length === 0).length,
    errorCount: rows.filter((r) => r.errors.length > 0).length,
    duplicateCount: rows.filter((r) => r.errors.length === 0 && r.duplicateOf).length,
  };
}

export type ImportOutcome = { imported: number; skippedDuplicates: number; rejected: ImportRowResult[] };

/**
 * Re-validates on the server (the preview shown in the browser is never trusted) and inserts all valid rows
 * in a single transaction: either every valid row is imported, or none are.
 */
export async function commitCustomerImport(
  ctx: Ctx,
  csvText: string,
  mapping: ImportMapping,
  duplicates: "skip" | "import",
): Promise<ImportOutcome> {
  const preview = await previewCustomerImport(ctx, csvText, mapping);
  if (mapping.name === undefined) throw invalid("Choose which column contains the customer name.");
  const toInsert = preview.rows.filter((r) => r.errors.length === 0 && (duplicates === "import" || !r.duplicateOf));
  const rejected = preview.rows.filter((r) => r.errors.length > 0);
  const skippedDuplicates = preview.rows.filter((r) => r.errors.length === 0 && r.duplicateOf && duplicates === "skip").length;
  if (toInsert.length === 0) return { imported: 0, skippedDuplicates, rejected };
  await withTenant(ctx, async (tx) => {
    const records = toInsert.map((r) => ({
      business_id: ctx.businessId,
      name: r.values.name,
      phone: r.values.phone || null,
      email: r.values.email.toLowerCase() || null,
      company: r.values.company || null,
      address: r.values.address || null,
      status: normaliseStatus(r.values.status) ?? "active",
      tags: parseInput(tagsField, r.values.tags.replace(/;/g, ",")),
      notes: r.values.notes || null,
      created_by: ctx.userId,
    }));
    for (let i = 0; i < records.length; i += 500) {
      const chunk = records.slice(i, i + 500);
      await tx`insert into customers ${tx(chunk as never, "business_id", "name", "phone", "email", "company", "address", "status", "tags", "notes", "created_by")}`;
    }
    await logActivity(tx, ctx, {
      type: "customer.imported",
      entityType: "customer",
      summary: `Imported ${records.length} customers from a spreadsheet`,
      metadata: { imported: records.length, rejected: rejected.length, skipped: skippedDuplicates },
    });
  });
  return { imported: toInsert.length, skippedDuplicates, rejected };
}

export async function exportCustomers(ctx: Ctx, params: CustomerListParams) {
  if (!can(ctx, "customers.view")) throw forbidden();
  const q = (params.q ?? "").trim().slice(0, 100);
  const status = CUSTOMER_STATUSES.includes(params.status as CustomerStatus) ? params.status : null;
  const tag = params.tag?.trim().toLowerCase() || null;
  return withTenant(ctx, (tx) => tx<Customer[]>`
    select c.* from customers c
    where c.business_id = ${ctx.businessId}
      ${params.archived ? tx`and c.archived_at is not null` : tx`and c.archived_at is null`}
      ${q ? searchCondition(tx, q) : tx``}
      ${status ? tx`and c.status = ${status}` : tx``}
      ${tag ? tx`and ${tag} = any(c.tags)` : tx``}
    order by lower(c.name)
    limit 50000`);
}
