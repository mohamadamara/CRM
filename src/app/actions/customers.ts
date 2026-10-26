"use server";

import { runAction } from "@/server/action";
import {
  createCustomer,
  updateCustomer,
  setCustomerArchived,
  previewCustomerImport,
  commitCustomerImport,
  findPossibleDuplicates,
  type ImportMapping,
} from "@/server/customers";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export async function saveCustomerAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    if (id) {
      await updateCustomer(ctx, id, formDataToObject(fd));
      return { data: { id }, message: "Customer saved" };
    }
    const newId = await createCustomer(ctx, formDataToObject(fd), { allowDuplicate: fd.get("allowDuplicate") === "on" });
    return { data: { id: newId }, message: "Customer added" };
  });
}

export async function quickCreateCustomerAction(name: string) {
  return runAction(async (ctx) => {
    const id = await createCustomer(ctx, { name }, { allowDuplicate: true });
    return { data: { id, name: name.trim() }, message: `Added ${name.trim()}` };
  });
}

export async function archiveCustomerAction(id: string, archived: boolean) {
  return runAction(async (ctx) => {
    await setCustomerArchived(ctx, id, archived);
    return { message: archived ? "Customer archived" : "Customer restored" };
  });
}

export async function duplicateCheckAction(input: { name: string; email?: string; phone?: string }, excludeId?: string) {
  return runAction(async (ctx) => ({ data: await findPossibleDuplicates(ctx, input, excludeId) }), { revalidate: false });
}

export async function importPreviewAction(csvText: string, mapping: ImportMapping | null) {
  return runAction(async (ctx) => ({ data: await previewCustomerImport(ctx, csvText, mapping ?? undefined) }), { revalidate: false });
}

export async function importCommitAction(csvText: string, mapping: ImportMapping, duplicates: "skip" | "import") {
  return runAction(async (ctx) => {
    const outcome = await commitCustomerImport(ctx, csvText, mapping, duplicates);
    return { data: outcome, message: `Imported ${outcome.imported} customer${outcome.imported === 1 ? "" : "s"}` };
  });
}
