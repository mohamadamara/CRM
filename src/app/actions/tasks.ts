"use server";

import { runAction } from "@/server/action";
import { createTask, updateTask, setTaskStatus, setTaskArchived, quickAddTask, TASK_STATUS_LABELS, type TaskStatus } from "@/server/tasks";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export async function saveTaskAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    if (id) {
      await updateTask(ctx, id, formDataToObject(fd));
      return { data: { id }, message: "Task saved" };
    }
    const newId = await createTask(ctx, formDataToObject(fd));
    return { data: { id: newId }, message: "Task created" };
  });
}

export async function quickAddTaskAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  return runAction(async (ctx) => {
    const id = await quickAddTask(ctx, String(fd.get("title") ?? ""), String(fd.get("due") ?? "") || null, {
      customerId: (fd.get("customerId") as string) || null,
      projectId: (fd.get("projectId") as string) || null,
    });
    return { data: { id }, message: "Task added" };
  });
}

export async function setTaskStatusAction(id: string, status: string) {
  return runAction(async (ctx) => {
    await setTaskStatus(ctx, id, status);
    return { message: status === "completed" ? "Task completed" : `Moved to ${TASK_STATUS_LABELS[status as TaskStatus] ?? status}` };
  });
}

export async function archiveTaskAction(id: string, archived: boolean) {
  return runAction(async (ctx) => {
    await setTaskArchived(ctx, id, archived);
    return { message: archived ? "Task deleted" : "Task restored" };
  });
}
