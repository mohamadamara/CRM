"use server";

import { runAction, runQuery } from "@/server/action";
import { createIncome, updateIncome, archiveIncome, createExpense, updateExpense, archiveExpense, getExpense } from "@/server/finance";
import {
  createInvoiceDraft,
  updateInvoiceDraft,
  issueInvoice,
  voidInvoice,
  recordPayment,
  discardInvoiceDraft,
  type DraftInput,
} from "@/server/invoices";
import { uploadDocument } from "@/server/documents";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export async function saveIncomeAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    if (id) {
      await updateIncome(ctx, id, formDataToObject(fd));
      return { data: { id }, message: "Income saved" };
    }
    const res = await createIncome(ctx, formDataToObject(fd));
    return { data: { id: res.id }, message: res.duplicate ? "Already recorded — not added twice" : "Income recorded" };
  });
}

export async function saveExpenseAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    let expenseId = id;
    let message = "Expense saved";
    if (id) {
      await updateExpense(ctx, id, formDataToObject(fd));
    } else {
      const res = await createExpense(ctx, formDataToObject(fd));
      expenseId = res.id;
      message = res.duplicate ? "Already recorded — not added twice" : "Expense recorded";
      if (res.duplicate) return { data: { id: expenseId }, message };
    }
    const receipt = fd.get("receipt");
    if (receipt instanceof File && receipt.size > 0) {
      try {
        await uploadDocument(ctx, { name: receipt.name, type: receipt.type, data: Buffer.from(await receipt.arrayBuffer()) }, { expenseId });
        message += " with receipt";
      } catch (err) {
        // The expense itself is saved; say clearly that the receipt still needs uploading.
        return { data: { id: expenseId }, message: `${message}, but the receipt was not uploaded: ${(err as Error).message}` };
      }
    }
    return { data: { id: expenseId }, message };
  });
}

export async function expenseReceiptsAction(id: string) {
  const res = await runQuery((ctx) => getExpense(ctx, id));
  return res?.receipts ?? [];
}

export async function archiveIncomeAction(id: string, reason: string) {
  return runAction(async (ctx) => {
    await archiveIncome(ctx, id, reason || null);
    return { message: "Record archived" };
  });
}

export async function archiveExpenseAction(id: string, reason: string) {
  return runAction(async (ctx) => {
    await archiveExpense(ctx, id, reason || null);
    return { message: "Expense archived" };
  });
}

export async function saveInvoiceDraftAction(id: string | null, draft: DraftInput) {
  return runAction(async (ctx) => {
    if (id) {
      await updateInvoiceDraft(ctx, id, draft);
      return { data: { id }, message: "Draft saved" };
    }
    const newId = await createInvoiceDraft(ctx, draft);
    return { data: { id: newId }, message: "Draft saved" };
  });
}

export async function issueInvoiceAction(id: string) {
  return runAction(async (ctx) => {
    const number = await issueInvoice(ctx, id);
    return { data: { number }, message: `Invoice ${number} issued` };
  });
}

export async function voidInvoiceAction(id: string, reason: string) {
  return runAction(async (ctx) => {
    await voidInvoice(ctx, id, reason);
    return { message: "Invoice voided" };
  });
}

export async function discardInvoiceAction(id: string) {
  return runAction(async (ctx) => {
    await discardInvoiceDraft(ctx, id);
    return { message: "Draft deleted" };
  });
}

export async function recordPaymentAction(_prev: ActionResult | null, fd: FormData) {
  return runAction(async (ctx) => {
    const res = await recordPayment(ctx, String(fd.get("invoiceId") ?? ""), formDataToObject(fd));
    if (res.duplicate) return { message: "This payment was already recorded" };
    return { message: res.status === "paid" ? "Payment recorded — invoice is paid in full" : "Payment recorded" };
  });
}
