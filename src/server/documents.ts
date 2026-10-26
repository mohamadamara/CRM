import { z } from "zod";
import { randomUUID } from "node:crypto";
import { withTenant } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity } from "./activity";
import { storage } from "./storage";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { optionalUuid, parseInput, uuid } from "@/lib/validation";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Allowed types: extension -> accepted MIME types and an optional magic-number check. */
const ALLOWED: Record<string, { mime: string[]; magic?: (b: Buffer) => boolean }> = {
  pdf: { mime: ["application/pdf"], magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  png: { mime: ["image/png"], magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  webp: { mime: ["image/webp"], magic: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  heic: { mime: ["image/heic", "image/heif"] },
  txt: { mime: ["text/plain"] },
  csv: { mime: ["text/csv", "application/vnd.ms-excel", "text/plain"] },
  doc: { mime: ["application/msword"] },
  docx: {
    mime: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    magic: (b) => b[0] === 0x50 && b[1] === 0x4b,
  },
  xls: { mime: ["application/vnd.ms-excel"] },
  xlsx: {
    mime: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    magic: (b) => b[0] === 0x50 && b[1] === 0x4b,
  },
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED);

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, "_").replace(/^\.+/, "").trim();
  return (cleaned || "file").slice(0, 200);
}

export function validateUpload(fileName: string, declaredType: string, data: Buffer): { contentType: string; ext: string } {
  if (data.length === 0) throw invalid("The file is empty.");
  if (data.length > MAX_FILE_BYTES) throw invalid("Files can be at most 10 MB.");
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const rule = ALLOWED[ext];
  if (!rule) throw invalid(`This file type isn't allowed. Use: ${ALLOWED_EXTENSIONS.join(", ")}.`);
  const declared = (declaredType || "").toLowerCase();
  // Browsers sometimes send an empty or generic type; we then use the type implied by the extension.
  if (declared && declared !== "application/octet-stream" && !rule.mime.includes(declared)) {
    throw invalid("The file's type doesn't match its name.");
  }
  if (rule.magic && !rule.magic(data)) throw invalid("The file content doesn't match its type. It may be damaged.");
  return { contentType: rule.mime[0], ext };
}

const linkSchema = z.object({
  customerId: optionalUuid,
  projectId: optionalUuid,
  expenseId: optionalUuid,
});

export type DocumentRow = {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  customerId: string | null;
  customerName: string | null;
  projectId: string | null;
  projectName: string | null;
  expenseId: string | null;
  uploadedByName: string | null;
  createdAt: Date;
};

export async function uploadDocument(
  ctx: Ctx,
  file: { name: string; type: string; data: Buffer },
  links: unknown,
): Promise<string> {
  if (!can(ctx, "documents.upload")) throw forbidden();
  const link = parseInput(linkSchema, links);
  if (link.expenseId && !can(ctx, "finance.manage")) throw forbidden();
  const fileName = sanitizeFileName(file.name);
  const { contentType } = validateUpload(fileName, file.type, file.data);
  const id = randomUUID();
  const storageKey = `${ctx.businessId}/${id}`;
  // Check the links are visible to this user before storing anything.
  await withTenant(ctx, async (tx) => {
    if (link.customerId) {
      const [c] = await tx`select 1 from customers where id = ${link.customerId} and business_id = ${ctx.businessId}`;
      if (!c) throw notFound("Customer");
    }
    if (link.projectId) {
      const [p] = await tx`select 1 from projects where id = ${link.projectId} and business_id = ${ctx.businessId}`;
      if (!p) throw notFound("Job");
    }
    if (link.expenseId) {
      const [e] = await tx`select 1 from expenses where id = ${link.expenseId} and business_id = ${ctx.businessId}`;
      if (!e) throw notFound("Expense");
    }
  });
  await storage().put(storageKey, file.data, contentType);
  try {
    await withTenant(ctx, async (tx) => {
      await tx`
        insert into documents (id, business_id, file_name, content_type, size_bytes, storage_key, customer_id, project_id, expense_id, uploaded_by)
        values (${id}, ${ctx.businessId}, ${fileName}, ${contentType}, ${file.data.length}, ${storageKey},
                ${link.customerId}, ${link.projectId}, ${link.expenseId}, ${ctx.userId})`;
      await logActivity(tx, ctx, {
        type: "document.uploaded",
        entityType: "document",
        entityId: id,
        customerId: link.customerId,
        summary: `Uploaded ${fileName}`,
        metadata: { sizeBytes: file.data.length },
      });
    });
  } catch (err) {
    await storage().remove(storageKey).catch(() => {});
    throw err;
  }
  return id;
}

export async function listDocuments(
  ctx: Ctx,
  p: { q?: string; kind?: string; customerId?: string; projectId?: string; page?: number } = {},
): Promise<Paged<DocumentRow>> {
  if (!can(ctx, "documents.view")) throw forbidden();
  const page = Math.max(1, p.page ?? 1);
  const q = (p.q ?? "").trim().slice(0, 100);
  const customerId = z.uuid().safeParse(p.customerId).success ? p.customerId! : null;
  const projectId = z.uuid().safeParse(p.projectId).success ? p.projectId! : null;
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where d.business_id = ${ctx.businessId} and d.archived_at is null
      ${q ? tx`and d.file_name ilike ${"%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"}` : tx``}
      ${p.kind === "receipts" ? tx`and d.expense_id is not null` : tx``}
      ${p.kind === "images" ? tx`and d.content_type like 'image/%'` : tx``}
      ${p.kind === "pdf" ? tx`and d.content_type = 'application/pdf'` : tx``}
      ${customerId ? tx`and d.customer_id = ${customerId}` : tx``}
      ${projectId ? tx`and d.project_id = ${projectId}` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from documents d ${where}`;
    const rows = await tx<DocumentRow[]>`
      select d.id, d.file_name, d.content_type, d.size_bytes, d.customer_id, c.name as customer_name, d.project_id,
        p.name as project_name, d.expense_id, u.name as uploaded_by_name, d.created_at
      from documents d left join customers c on c.id = d.customer_id left join projects p on p.id = d.project_id
      left join people u on u.id = d.uploaded_by
      ${where} order by d.created_at desc limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
    return { rows, total, page, pageSize: PAGE_SIZE };
  });
}

/** Returns the file only if Row Level Security lets this member see the document. */
export async function readDocument(ctx: Ctx, id: string): Promise<{ fileName: string; contentType: string; data: Buffer }> {
  const docId = parseInput(uuid, id);
  const doc = await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ fileName: string; contentType: string; storageKey: string }[]>`
      select file_name, content_type, storage_key from documents
      where id = ${docId} and business_id = ${ctx.businessId} and archived_at is null`;
    return row;
  });
  if (!doc) throw notFound("Document");
  try {
    return { fileName: doc.fileName, contentType: doc.contentType, data: await storage().get(doc.storageKey) };
  } catch {
    throw new AppError("not_found", "The file is missing from storage.");
  }
}

export async function archiveDocument(ctx: Ctx, id: string) {
  const docId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ fileName: string; customerId: string | null; uploadedBy: string; expenseId: string | null }[]>`
      select file_name, customer_id, uploaded_by, expense_id from documents where id = ${docId} and business_id = ${ctx.businessId} and archived_at is null for update`;
    if (!row) throw notFound("Document");
    if (!can(ctx, "documents.manage") && row.uploadedBy !== ctx.userId) throw forbidden();
    if (row.expenseId && !can(ctx, "finance.manage")) throw forbidden();
    await tx`update documents set archived_at = now() where id = ${docId}`;
    await logActivity(tx, ctx, {
      type: "document.removed",
      entityType: "document",
      entityId: docId,
      customerId: row.customerId,
      summary: `Removed ${row.fileName}`,
    });
  });
}
