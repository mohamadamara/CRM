"use server";

import { runAction } from "@/server/action";
import { createProject, updateProject, setProjectStatus, setProjectArchived, PROJECT_STATUS_LABELS, type ProjectStatus } from "@/server/projects";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export async function saveProjectAction(_prev: ActionResult<{ id: string }> | null, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  return runAction(async (ctx) => {
    const input = { ...formDataToObject(fd), memberIds: fd.getAll("memberIds").map(String) };
    if (id) {
      await updateProject(ctx, id, input);
      return { data: { id }, message: "Job saved" };
    }
    const newId = await createProject(ctx, input);
    return { data: { id: newId }, message: "Job created" };
  });
}

export async function setProjectStatusAction(id: string, status: string) {
  return runAction(async (ctx) => {
    await setProjectStatus(ctx, id, status);
    return { message: `Moved to ${PROJECT_STATUS_LABELS[status as ProjectStatus] ?? status}` };
  });
}

export async function archiveProjectAction(id: string, archived: boolean) {
  return runAction(async (ctx) => {
    await setProjectArchived(ctx, id, archived);
    return { message: archived ? "Job archived" : "Job restored" };
  });
}
