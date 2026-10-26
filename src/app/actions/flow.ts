"use server";

import { runAction } from "@/server/action";
import {
  addLessons,
  addOwnerMoney,
  archiveLesson,
  archiveOwnerMoney,
  recordPayout,
  recordStudentPayment,
  saveBill,
  saveStudent,
  saveWorker,
} from "@/server/flow";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

const idOf = (fd: FormData) => String(fd.get("id") ?? "") || null;

export async function saveStudentAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await saveStudent(ctx, idOf(fd), formDataToObject(fd));
    return { data: { id }, message: idOf(fd) ? "Student saved" : "Student added" };
  });
}

export async function addLessonsAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await addLessons(ctx, formDataToObject(fd));
    return { data: { id }, message: "Lesson added" };
  });
}

export async function archiveLessonAction(id: string) {
  return runAction(async (ctx) => {
    await archiveLesson(ctx, id);
    return { message: "Lesson removed" };
  });
}

export async function studentPaymentAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const res = await recordStudentPayment(ctx, formDataToObject(fd));
    return { data: { id: res.id }, message: res.duplicate ? "Already recorded — not added twice" : "Payment recorded" };
  });
}

export async function saveWorkerAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await saveWorker(ctx, idOf(fd), formDataToObject(fd));
    return { data: { id }, message: idOf(fd) ? "Worker saved" : "Worker added" };
  });
}

export async function saveBillAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await saveBill(ctx, idOf(fd), formDataToObject(fd));
    return { data: { id }, message: idOf(fd) ? "Bill saved" : "Bill added" };
  });
}

export async function payoutAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const res = await recordPayout(ctx, formDataToObject(fd));
    return { data: { id: res.id }, message: res.duplicate ? "Already recorded — not added twice" : "Payment recorded" };
  });
}

export async function ownerMoneyAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await addOwnerMoney(ctx, formDataToObject(fd));
    return { data: { id }, message: "Saved" };
  });
}

export async function archiveOwnerMoneyAction(id: string) {
  return runAction(async (ctx) => {
    await archiveOwnerMoney(ctx, id);
    return { message: "Record removed" };
  });
}
