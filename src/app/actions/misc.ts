"use server";

import { runAction, runQuery } from "@/server/action";
import { globalSearch, pickerOptions } from "@/server/search";
import { listNotifications, markNotificationsRead } from "@/server/notifications";
import { uploadDocument, archiveDocument } from "@/server/documents";
import { updateBusinessSettings } from "@/server/business";
import { formDataToObject } from "@/lib/validation";
import { invalid, type ActionResult } from "@/lib/errors";

export async function searchAction(q: string) {
  return (await runQuery((ctx) => globalSearch(ctx, q))) ?? [];
}

export async function pickerAction(kind: string, q: string, selectedId?: string | null) {
  return (await runQuery((ctx) => pickerOptions(ctx, kind, q, selectedId))) ?? [];
}

export async function notificationsAction() {
  return (await runQuery((ctx) => listNotifications(ctx, 30))) ?? { items: [], unread: 0 };
}

export async function markNotificationsReadAction(id?: string) {
  return runAction(async (ctx) => {
    await markNotificationsRead(ctx, id);
  });
}

export async function uploadDocumentAction(_prev: ActionResult | null, fd: FormData) {
  return runAction(async (ctx) => {
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) throw invalid("Choose a file first.", { files: "Choose a file" });
    const links = { customerId: fd.get("customerId"), projectId: fd.get("projectId"), expenseId: fd.get("expenseId") };
    let done = 0;
    for (const file of files) {
      await uploadDocument(ctx, { name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) }, links);
      done++;
    }
    return { message: done === 1 ? "File uploaded" : `${done} files uploaded` };
  });
}

export async function archiveDocumentAction(id: string) {
  return runAction(async (ctx) => {
    await archiveDocument(ctx, id);
    return { message: "File removed" };
  });
}

export async function saveSettingsAction(_prev: ActionResult | null, fd: FormData) {
  return runAction(async (ctx) => {
    await updateBusinessSettings(ctx, formDataToObject(fd));
    return { message: "Settings saved" };
  });
}
