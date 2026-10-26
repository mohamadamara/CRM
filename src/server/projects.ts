import { z } from "zod";
import { withTenant, type Tx } from "./db";
import { PAGE_SIZE, type Ctx, type Paged } from "./types";
import { logActivity, listActivity, type ActivityRow } from "./activity";
import { can } from "@/lib/permissions";
import { forbidden, invalid, notFound } from "@/lib/errors";
import { optionalDate, optionalText, optionalUuid, parseInput, requiredText, uuid } from "@/lib/validation";
import { isValidCurrency, parseMoney } from "@/lib/money";
import { PRIORITIES, type Priority, type Task } from "./tasks";

export const PROJECT_STATUSES = ["planned", "in_progress", "waiting", "completed", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: "Planned",
  in_progress: "In progress",
  waiting: "Waiting",
  completed: "Completed",
  cancelled: "Cancelled",
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  customerId: string | null;
  customerName: string | null;
  status: ProjectStatus;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  priceMinor: number | null;
  currency: string | null;
  notes: string | null;
  createdAt: Date;
  archivedAt: Date | null;
  totalTasks: number;
  doneTasks: number;
  members: { userId: string; name: string }[];
};

const projectSchema = z.object({
  name: requiredText(200, "Name"),
  description: optionalText(10000, "Description"),
  customerId: optionalUuid,
  status: z.enum(PROJECT_STATUSES).default("planned"),
  priority: z.enum(PRIORITIES).default("medium"),
  startDate: optionalDate("Start date"),
  dueDate: optionalDate("Due date"),
  price: z.string().optional().nullable(),
  currency: z.string().trim().toUpperCase().optional().nullable(),
  notes: optionalText(10000, "Notes"),
  memberIds: z.array(z.uuid()).max(50).default([]),
});

function parseProject(ctx: Ctx, input: unknown) {
  const data = parseInput(projectSchema, input);
  if (data.startDate && data.dueDate && data.dueDate < data.startDate) {
    throw invalid("The due date can't be before the start date.", { dueDate: "Before start date" });
  }
  let priceMinor: number | null = null;
  let currency: string | null = null;
  if (data.price && data.price.trim() !== "") {
    currency = data.currency || ctx.business.defaultCurrency;
    if (!isValidCurrency(currency)) throw invalid("Choose a valid currency.", { currency: "Invalid currency" });
    priceMinor = parseMoney(data.price, currency);
    if (priceMinor === null) throw invalid("Enter the price as a number, e.g. 1200 or 1200.50", { price: "Invalid amount" });
  }
  return { ...data, priceMinor, currency, memberIds: [...new Set(data.memberIds)] };
}

const projectSelect = (tx: Tx) => tx`
  select pr.*, c.name as customer_name,
    (select count(*)::int from tasks t where t.project_id = pr.id and t.archived_at is null) as total_tasks,
    (select count(*)::int from tasks t where t.project_id = pr.id and t.archived_at is null and t.status = 'completed') as done_tasks,
    coalesce((select json_agg(json_build_object('userId', pm.user_id, 'name', pe.name) order by pe.name)
              from project_members pm join people pe on pe.id = pm.user_id where pm.project_id = pr.id), '[]'::json) as members
  from projects pr left join customers c on c.id = pr.customer_id`;

export async function listProjects(
  ctx: Ctx,
  params: { q?: string; status?: string; customerId?: string; page?: number; includeClosed?: boolean } = {},
): Promise<Paged<Project>> {
  const page = Math.max(1, params.page ?? 1);
  const q = (params.q ?? "").trim().slice(0, 100);
  const status = PROJECT_STATUSES.includes(params.status as ProjectStatus) ? params.status : null;
  const customerId = z.uuid().safeParse(params.customerId).success ? params.customerId! : null;
  return withTenant(ctx, async (tx) => {
    const where = tx`
      where pr.business_id = ${ctx.businessId} and pr.archived_at is null
      ${q ? tx`and pr.name ilike ${"%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"}` : tx``}
      ${status ? tx`and pr.status = ${status}` : params.includeClosed ? tx`` : tx`and pr.status not in ('completed', 'cancelled')`}
      ${customerId ? tx`and pr.customer_id = ${customerId}` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from projects pr ${where}`;
    const rows = await tx<Project[]>`
      ${projectSelect(tx)} ${where}
      order by case pr.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, pr.due_date nulls last, pr.created_at desc
      limit ${PAGE_SIZE * 4} offset ${(page - 1) * PAGE_SIZE * 4}`;
    return { rows, total, page, pageSize: PAGE_SIZE * 4 };
  });
}

export type ProjectDetail = {
  project: Project;
  tasks: Task[];
  appointments: { id: string; title: string; startsAt: Date; status: string; employeeName: string | null }[];
  invoices: { id: string; number: string | null; status: string; currency: string; totalMinor: number; amountPaidMinor: number }[] | null;
  expensesTotal: { currency: string; totalMinor: number }[] | null;
  documents: { id: string; fileName: string; sizeBytes: number; createdAt: Date }[];
  activity: ActivityRow[];
};

export async function getProjectDetail(ctx: Ctx, id: string): Promise<ProjectDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const finance = can(ctx, "finance.view");
  return withTenant(ctx, async (tx) => {
    const [project] = await tx<Project[]>`${projectSelect(tx)} where pr.id = ${id} and pr.business_id = ${ctx.businessId}`;
    if (!project) return null;
    const [tasks, appointments, invoices, expensesTotal, documents, activity] = await Promise.all([
      tx<Task[]>`
        select t.*, a.name as assignee_name from tasks t left join people a on a.id = t.assignee_id
        where t.business_id = ${ctx.businessId} and t.project_id = ${id} and t.archived_at is null
        order by (t.status = 'completed'), t.due_date nulls last, t.created_at`,
      tx<ProjectDetail["appointments"]>`
        select a.id, a.title, a.starts_at, a.status, e.name as employee_name from appointments a left join people e on e.id = a.employee_id
        where a.business_id = ${ctx.businessId} and a.project_id = ${id} order by a.starts_at desc limit 30`,
      finance
        ? tx<NonNullable<ProjectDetail["invoices"]>>`
            select id, number, status, currency, total_minor, amount_paid_minor from invoices
            where business_id = ${ctx.businessId} and project_id = ${id} order by created_at desc`
        : Promise.resolve(null),
      finance
        ? tx<NonNullable<ProjectDetail["expensesTotal"]>>`
            select currency, sum(amount_minor)::bigint as total_minor from expenses
            where business_id = ${ctx.businessId} and project_id = ${id} and archived_at is null group by currency`
        : Promise.resolve(null),
      tx<ProjectDetail["documents"]>`
        select id, file_name, size_bytes, created_at from documents
        where business_id = ${ctx.businessId} and project_id = ${id} and archived_at is null order by created_at desc`,
      listActivity(tx, { entityType: "project", entityId: id, limit: 30 }),
    ]);
    return { project, tasks, appointments, invoices, expensesTotal, documents, activity };
  });
}

async function setMembers(tx: Tx, ctx: Ctx, projectId: string, memberIds: string[]) {
  await tx`delete from project_members where project_id = ${projectId} and business_id = ${ctx.businessId}`;
  if (memberIds.length) {
    const rows = memberIds.map((userId) => ({ business_id: ctx.businessId, project_id: projectId, user_id: userId }));
    await tx`insert into project_members ${tx(rows as never, "business_id", "project_id", "user_id")}`;
  }
}

export async function createProject(ctx: Ctx, input: unknown): Promise<string> {
  if (!can(ctx, "projects.manage")) throw forbidden();
  const data = parseProject(ctx, input);
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into projects (business_id, name, description, customer_id, status, priority, start_date, due_date, price_minor, currency, notes, created_by)
      values (${ctx.businessId}, ${data.name}, ${data.description}, ${data.customerId}, ${data.status}, ${data.priority},
              ${data.startDate}, ${data.dueDate}, ${data.priceMinor}, ${data.currency}, ${data.notes}, ${ctx.userId})
      returning id`;
    await setMembers(tx, ctx, row.id, data.memberIds);
    for (const userId of data.memberIds) {
      if (userId !== ctx.userId) {
        await tx`select app.notify(${ctx.businessId}, ${userId}, 'project.member', ${`You were added to ${data.name}`}, null,
          ${`/projects/${row.id}`}, ${`project-member:${row.id}:${userId}`})`;
      }
    }
    await logActivity(tx, ctx, {
      type: "project.created",
      entityType: "project",
      entityId: row.id,
      customerId: data.customerId,
      summary: `Created job “${data.name}”`,
    });
    return row.id;
  });
}

export async function updateProject(ctx: Ctx, id: string, input: unknown) {
  if (!can(ctx, "projects.manage")) throw forbidden();
  const projectId = parseInput(uuid, id);
  const data = parseProject(ctx, input);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<{ status: ProjectStatus; name: string }[]>`
      select status, name from projects where id = ${projectId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Job");
    await tx`
      update projects set name = ${data.name}, description = ${data.description}, customer_id = ${data.customerId},
        status = ${data.status}, priority = ${data.priority}, start_date = ${data.startDate}, due_date = ${data.dueDate},
        price_minor = ${data.priceMinor}, currency = ${data.currency}, notes = ${data.notes}
      where id = ${projectId}`;
    await setMembers(tx, ctx, projectId, data.memberIds);
    await logActivity(tx, ctx, {
      type: before.status !== data.status ? "project.status_changed" : "project.updated",
      entityType: "project",
      entityId: projectId,
      customerId: data.customerId,
      summary:
        before.status !== data.status
          ? `Moved “${data.name}” to ${PROJECT_STATUS_LABELS[data.status]}`
          : `Updated job “${data.name}”`,
    });
  });
}

export async function setProjectStatus(ctx: Ctx, id: string, statusInput: string) {
  if (!can(ctx, "projects.manage")) throw forbidden();
  const projectId = parseInput(uuid, id);
  const status = parseInput(z.enum(PROJECT_STATUSES), statusInput);
  await withTenant(ctx, async (tx) => {
    const [before] = await tx<{ status: ProjectStatus; name: string; customerId: string | null }[]>`
      select status, name, customer_id from projects where id = ${projectId} and business_id = ${ctx.businessId} for update`;
    if (!before) throw notFound("Job");
    if (before.status === status) return;
    await tx`update projects set status = ${status} where id = ${projectId}`;
    await logActivity(tx, ctx, {
      type: "project.status_changed",
      entityType: "project",
      entityId: projectId,
      customerId: before.customerId,
      summary: `Moved “${before.name}” to ${PROJECT_STATUS_LABELS[status]}`,
      metadata: { from: before.status, to: status },
    });
  });
}

export async function setProjectArchived(ctx: Ctx, id: string, archived: boolean) {
  if (!can(ctx, "projects.manage")) throw forbidden();
  const projectId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ name: string; customerId: string | null }[]>`
      update projects set archived_at = ${archived ? tx`now()` : null}
      where id = ${projectId} and business_id = ${ctx.businessId} returning name, customer_id`;
    if (!row) throw notFound("Job");
    await logActivity(tx, ctx, {
      type: archived ? "project.archived" : "project.restored",
      entityType: "project",
      entityId: projectId,
      customerId: row.customerId,
      summary: archived ? `Archived job “${row.name}”` : `Restored job “${row.name}”`,
    });
  });
}
