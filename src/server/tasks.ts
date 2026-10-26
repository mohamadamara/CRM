import { z } from "zod";
import { withTenant, type Tx } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity } from "./activity";
import { can } from "@/lib/permissions";
import { forbidden, invalid, notFound } from "@/lib/errors";
import { optionalDate, optionalText, optionalUuid, parseInput, requiredText, uuid } from "@/lib/validation";
import { addDays, todayIn } from "@/lib/time";

export const TASK_STATUSES = ["todo", "in_progress", "waiting", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  waiting: "Waiting",
  completed: "Completed",
};

export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  customerId: string | null;
  customerName: string | null;
  projectId: string | null;
  projectName: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  archivedAt: Date | null;
};

const taskSchema = z.object({
  title: requiredText(300, "Title"),
  description: optionalText(10000, "Description"),
  status: z.enum(TASK_STATUSES).default("todo"),
  priority: z.enum(PRIORITIES).default("medium"),
  assigneeId: optionalUuid,
  dueDate: optionalDate("Due date"),
  customerId: optionalUuid,
  projectId: optionalUuid,
});

export type TaskView = "all" | "today" | "upcoming" | "overdue" | "completed" | "mine" | "board";

export type TaskListParams = {
  view?: string;
  q?: string;
  assignee?: string;
  priority?: string;
  customerId?: string;
  projectId?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
};

const SORTS: Record<string, string> = {
  due: "t.due_date asc nulls last, t.created_at desc",
  priority: "case t.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, t.due_date asc nulls last",
  recent: "t.created_at desc",
  updated: "t.updated_at desc",
};

const taskSelect = (tx: Tx) => tx`
  select t.*, a.name as assignee_name, c.name as customer_name, p.name as project_name, cb.name as created_by_name
  from tasks t
  left join people a on a.id = t.assignee_id
  left join customers c on c.id = t.customer_id
  left join projects p on p.id = t.project_id
  left join people cb on cb.id = t.created_by`;

export async function listTasks(ctx: Ctx, params: TaskListParams = {}): Promise<Paged<Task>> {
  const today = todayIn(ctx.business.timezone);
  const view = (params.view ?? "all") as TaskView;
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(params.pageSize ?? PAGE_SIZE, 500);
  const q = (params.q ?? "").trim().slice(0, 100);
  const assignee = params.assignee === "me" ? ctx.userId : z.uuid().safeParse(params.assignee).success ? params.assignee! : null;
  const unassigned = params.assignee === "none";
  const priority = PRIORITIES.includes(params.priority as Priority) ? params.priority : null;
  const customerId = z.uuid().safeParse(params.customerId).success ? params.customerId! : null;
  const projectId = z.uuid().safeParse(params.projectId).success ? params.projectId! : null;
  const order = SORTS[params.sort ?? (view === "completed" ? "updated" : "due")] ?? SORTS.due;

  return withTenant(ctx, async (tx) => {
    const where = tx`
      where t.business_id = ${ctx.businessId} and t.archived_at is null
      ${view === "today" ? tx`and t.status <> 'completed' and t.due_date = ${today}` : tx``}
      ${view === "upcoming" ? tx`and t.status <> 'completed' and t.due_date > ${today} and t.due_date <= ${addDays(today, 14)}` : tx``}
      ${view === "overdue" ? tx`and t.status <> 'completed' and t.due_date < ${today}` : tx``}
      ${view === "completed" ? tx`and t.status = 'completed'` : tx``}
      ${view === "all" ? tx`and t.status <> 'completed'` : tx``}
      ${view === "mine" ? tx`and t.status <> 'completed' and t.assignee_id = ${ctx.userId}` : tx``}
      ${view === "board" ? tx`and (t.status <> 'completed' or t.completed_at > now() - interval '14 days')` : tx``}
      ${q ? tx`and (t.title ilike ${"%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"})` : tx``}
      ${assignee ? tx`and t.assignee_id = ${assignee}` : tx``}
      ${unassigned ? tx`and t.assignee_id is null` : tx``}
      ${priority ? tx`and t.priority = ${priority}` : tx``}
      ${customerId ? tx`and t.customer_id = ${customerId}` : tx``}
      ${projectId ? tx`and t.project_id = ${projectId}` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from tasks t ${where}`;
    const rows = await tx<Task[]>`${taskSelect(tx)} ${where} order by ${tx.unsafe(order)}, t.id limit ${pageSize} offset ${(page - 1) * pageSize}`;
    return { rows, total, page, pageSize };
  });
}

export async function getTask(ctx: Ctx, id: string): Promise<Task | null> {
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<Task[]>`${taskSelect(tx)} where t.id = ${id} and t.business_id = ${ctx.businessId}`;
    return row ?? null;
  });
}

async function notifyAssignee(tx: Tx, ctx: Ctx, taskId: string, assigneeId: string | null, title: string) {
  if (!assigneeId || assigneeId === ctx.userId) return;
  await tx`select app.notify(${ctx.businessId}, ${assigneeId}, 'task.assigned', ${`New task: ${title}`},
    ${`${ctx.userName} assigned you a task`}, ${`/tasks?task=${taskId}`}, ${`task-assigned:${taskId}:${assigneeId}`})`;
}

export async function createTask(ctx: Ctx, input: unknown): Promise<string> {
  if (!can(ctx, "tasks.create")) throw forbidden();
  const data = parseInput(taskSchema, input);
  if (!can(ctx, "tasks.manage")) {
    // Employees can only add tasks for themselves.
    if (data.assigneeId && data.assigneeId !== ctx.userId) throw forbidden("You can only create tasks for yourself.");
    data.assigneeId = ctx.userId;
  }
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into tasks (business_id, title, description, status, priority, assignee_id, due_date, customer_id, project_id, created_by, completed_at)
      values (${ctx.businessId}, ${data.title}, ${data.description}, ${data.status}, ${data.priority}, ${data.assigneeId},
              ${data.dueDate}, ${data.customerId}, ${data.projectId}, ${ctx.userId}, ${data.status === "completed" ? tx`now()` : null})
      returning id`;
    await logActivity(tx, ctx, {
      type: "task.created",
      entityType: "task",
      entityId: row.id,
      customerId: data.customerId,
      summary: `Created task "${data.title}"`,
      metadata: { projectId: data.projectId },
    });
    await notifyAssignee(tx, ctx, row.id, data.assigneeId, data.title);
    return row.id;
  });
}

export async function updateTask(ctx: Ctx, id: string, input: unknown) {
  const taskId = parseInput(uuid, id);
  const data = parseInput(taskSchema, input);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Task[]>`select * from tasks where id = ${taskId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Task");
    if (!can(ctx, "tasks.manage")) {
      if (before.createdBy !== ctx.userId) throw forbidden("You can only change the status of tasks assigned to you.");
      if (data.assigneeId !== before.assigneeId) throw forbidden("Only managers can reassign tasks.");
    }
    const completedAt = data.status === "completed" ? (before.status === "completed" ? before.completedAt : new Date()) : null;
    await tx`
      update tasks set title = ${data.title}, description = ${data.description}, status = ${data.status}, priority = ${data.priority},
        assignee_id = ${data.assigneeId}, due_date = ${data.dueDate}, customer_id = ${data.customerId}, project_id = ${data.projectId},
        completed_at = ${completedAt}
      where id = ${taskId}`;
    if (before.assigneeId !== data.assigneeId) {
      await logActivity(tx, ctx, {
        type: "task.assigned",
        entityType: "task",
        entityId: taskId,
        customerId: data.customerId,
        summary: data.assigneeId ? `Reassigned "${data.title}"` : `Unassigned "${data.title}"`,
      });
      await notifyAssignee(tx, ctx, taskId, data.assigneeId, data.title);
    }
    if (before.status !== data.status) await logStatus(tx, ctx, taskId, data.title, data.status, data.customerId);
    else if (before.assigneeId === data.assigneeId) {
      await logActivity(tx, ctx, {
        type: "task.updated",
        entityType: "task",
        entityId: taskId,
        customerId: data.customerId,
        summary: `Updated task "${data.title}"`,
      });
    }
  });
}

async function logStatus(tx: Tx, ctx: Ctx, taskId: string, title: string, status: TaskStatus, customerId: string | null) {
  await logActivity(tx, ctx, {
    type: status === "completed" ? "task.completed" : "task.status_changed",
    entityType: "task",
    entityId: taskId,
    customerId,
    summary: status === "completed" ? `Completed "${title}"` : `Moved "${title}" to ${TASK_STATUS_LABELS[status]}`,
    metadata: { status },
  });
}

/** Status changes are allowed for staff and for the assignee. */
export async function setTaskStatus(ctx: Ctx, id: string, statusInput: string) {
  const taskId = parseInput(uuid, id);
  const status = parseInput(z.enum(TASK_STATUSES, { error: "Unknown status" }), statusInput);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Task[]>`select * from tasks where id = ${taskId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Task");
    if (!can(ctx, "tasks.manage") && before.assigneeId !== ctx.userId && before.createdBy !== ctx.userId) throw forbidden();
    if (before.status === status) return;
    await tx`
      update tasks set status = ${status}, completed_at = ${status === "completed" ? tx`now()` : null}
      where id = ${taskId}`;
    await logStatus(tx, ctx, taskId, before.title, status, before.customerId);
  });
}

export async function setTaskArchived(ctx: Ctx, id: string, archived: boolean) {
  const taskId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<Task[]>`select * from tasks where id = ${taskId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Task");
    if (!can(ctx, "tasks.manage") && before.createdBy !== ctx.userId) throw forbidden();
    await tx`update tasks set archived_at = ${archived ? tx`now()` : null} where id = ${taskId}`;
    await logActivity(tx, ctx, {
      type: archived ? "task.archived" : "task.restored",
      entityType: "task",
      entityId: taskId,
      customerId: before.customerId,
      summary: archived ? `Deleted task "${before.title}"` : `Restored task "${before.title}"`,
    });
  });
}

/** Quick add: "Call Dana tomorrow" style one-liners with optional due shortcut. */
export async function quickAddTask(ctx: Ctx, title: string, due: string | null, extra: { customerId?: string | null; projectId?: string | null } = {}) {
  const today = todayIn(ctx.business.timezone);
  const dueDate = due === "today" ? today : due === "tomorrow" ? addDays(today, 1) : due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null;
  if (!title.trim()) throw invalid("Type a task title first.", { title: "Required" });
  return createTask(ctx, {
    title,
    dueDate,
    assigneeId: can(ctx, "tasks.manage") ? null : ctx.userId,
    customerId: extra.customerId ?? null,
    projectId: extra.projectId ?? null,
  });
}

export async function exportTasks(ctx: Ctx, params: TaskListParams) {
  const result = await listTasks(ctx, { ...params, page: 1, pageSize: 500 });
  // For exports, page through everything the user may see (bounded).
  const rows = [...result.rows];
  let page = 2;
  while (rows.length < result.total && page <= 100) {
    const next = await listTasks(ctx, { ...params, page, pageSize: 500 });
    rows.push(...next.rows);
    page++;
  }
  return rows;
}
