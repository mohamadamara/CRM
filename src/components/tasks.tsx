"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Check, Circle, Loader2, MoreHorizontal, Plus, Trash2, User } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Dialog } from "@/components/ui/dialog";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { TaskForm, type TaskInitial } from "@/components/forms/record-forms";
import { archiveTaskAction, quickAddTaskAction, setTaskStatusAction } from "@/app/actions/tasks";
import { relativeDueLabel } from "@/lib/time";
import { cn } from "@/lib/cn";

export type TaskItem = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  customerId: string | null;
  customerName: string | null;
  projectId: string | null;
  projectName: string | null;
  createdBy: string;
};

const STATUSES = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting", label: "Waiting / blocked" },
  { value: "completed", label: "Completed" },
];

export function toTaskInitial(t: TaskItem, canEditDetails: boolean): TaskInitial {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    assigneeId: t.assigneeId,
    dueDate: t.dueDate,
    customer: t.customerId ? { id: t.customerId, label: t.customerName ?? "Customer" } : null,
    project: t.projectId ? { id: t.projectId, label: t.projectName ?? "Job" } : null,
    canEditDetails,
  };
}

/** Status changes are applied optimistically and rolled back with an error message if the server refuses. */
function useStatusChange() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [overrides, setOverride] = useOptimistic<Record<string, string>, { id: string; status: string }>({}, (state, u) => ({
    ...state,
    [u.id]: u.status,
  }));
  const change = (id: string, status: string, previous: string) =>
    start(async () => {
      setOverride({ id, status });
      const res = await setTaskStatusAction(id, status);
      if (res.ok) {
        toast.success(res.message ?? "Updated", status === "completed" ? { label: "Undo", onClick: () => void setTaskStatusAction(id, previous) } : undefined);
      } else toast.error(res.error);
    });
  return { overrides, change, pending };
}

export function TaskList({ tasks, today, emptyTitle = "No tasks here", emptyDescription }: { tasks: TaskItem[]; today: string; emptyTitle?: string; emptyDescription?: string }) {
  const app = useApp();
  const { overrides, change } = useStatusChange();
  const [editing, setEditing] = useState<TaskItem | null>(null);

  if (tasks.length === 0) return <EmptyState compact icon={<Check />} title={emptyTitle} description={emptyDescription} />;

  return (
    <>
      <ul className="divide-y divide-line">
        {tasks.map((t) => {
          const status = overrides[t.id] ?? t.status;
          const done = status === "completed";
          const due = t.dueDate && !done ? relativeDueLabel(t.dueDate, today) : null;
          const canChange = app.can("tasks.manage") || t.assigneeId === app.userId || t.createdBy === app.userId;
          return (
            <li key={t.id} className="group flex items-start gap-3 px-4 py-3 hover:bg-subtle/50 sm:px-5">
              <button
                type="button"
                disabled={!canChange}
                onClick={() => change(t.id, done ? "todo" : "completed", t.status)}
                aria-label={done ? `Reopen "${t.title}"` : `Mark "${t.title}" as completed`}
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                  done ? "border-success bg-success text-white" : "border-line-strong text-transparent hover:border-success hover:text-success",
                  !canChange && "cursor-not-allowed opacity-50",
                )}
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </button>
              <button type="button" onClick={() => setEditing(t)} className="min-w-0 flex-1 text-start">
                <span className={cn("block text-sm font-medium", done ? "text-ink-3 line-through" : "text-ink")}>{t.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                  {status !== "todo" && status !== "completed" && <StatusBadge kind="task" value={status} />}
                  {t.customerName && <span>{t.customerName}</span>}
                  {t.projectName && <span>· {t.projectName}</span>}
                  {app.can("tasks.manage") && (
                    <span className="flex items-center gap-1">
                      <User className="h-3 w-3" /> {t.assigneeName ?? "Unassigned"}
                    </span>
                  )}
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                <StatusBadge kind="priority" value={t.priority} />
                {due && (
                  <span className={cn("text-xs whitespace-nowrap", due.tone === "danger" ? "font-medium text-danger" : due.tone === "warning" ? "font-medium text-warning" : "text-ink-3")}>
                    {due.label}
                  </span>
                )}
                {canChange && <TaskMenu task={t} status={status} onChange={change} onEdit={() => setEditing(t)} />}
              </div>
            </li>
          );
        })}
      </ul>
      <TaskEditor task={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function TaskMenu({
  task,
  status,
  onChange,
  onEdit,
}: {
  task: TaskItem;
  status: string;
  onChange: (id: string, s: string, prev: string) => void;
  onEdit: () => void;
}) {
  const app = useApp();
  const toast = useToast();
  const canDelete = app.can("tasks.manage") || task.createdBy === app.userId;
  return (
    <Menu
      label="Task actions"
      trigger={(p) => (
        <button {...p} className="rounded-md p-1 text-ink-3 hover:bg-hover hover:text-ink" aria-label="Task actions">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}
    >
      {(close) => (
        <>
          {STATUSES.filter((s) => s.value !== status).map((s) => (
            <MenuItem
              key={s.value}
              icon={<Circle />}
              onSelect={() => {
                close();
                onChange(task.id, s.value, task.status);
              }}
            >
              Move to {s.label.toLowerCase()}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem
            onSelect={() => {
              close();
              onEdit();
            }}
          >
            Open
          </MenuItem>
          {canDelete && (
            <MenuItem
              tone="danger"
              icon={<Trash2 />}
              onSelect={async () => {
                close();
                const res = await archiveTaskAction(task.id, true);
                if (res.ok) toast.success("Task deleted", { label: "Undo", onClick: () => void archiveTaskAction(task.id, false) });
                else toast.error(res.error);
              }}
            >
              Delete
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  );
}

export function TaskEditor({ task, onClose }: { task: TaskItem | null; onClose: () => void }) {
  const app = useApp();
  const canEditDetails = !!task && (app.can("tasks.manage") || task.createdBy === app.userId);
  return (
    <Dialog open={!!task} onClose={onClose} title={canEditDetails ? "Edit task" : "Task"} size="lg">
      {task &&
        (canEditDetails ? (
          <TaskForm initial={toTaskInitial(task, true)} onCancel={onClose} onDone={onClose} />
        ) : (
          <ReadOnlyTask task={task} onClose={onClose} />
        ))}
    </Dialog>
  );
}

function ReadOnlyTask({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold">{task.title}</h3>
        {task.description && <p className="mt-2 text-sm whitespace-pre-wrap text-ink-2">{task.description}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-ink-3">Due</dt>
          <dd>{task.dueDate ? app.fmtDate(task.dueDate) : "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Priority</dt>
          <dd className="capitalize">{task.priority}</dd>
        </div>
        {task.customerName && (
          <div>
            <dt className="text-xs text-ink-3">Customer</dt>
            <dd>
              <Link href={`/customers/${task.customerId}`} className="text-accent hover:underline">
                {task.customerName}
              </Link>
            </dd>
          </div>
        )}
        {task.projectName && (
          <div>
            <dt className="text-xs text-ink-3">Job</dt>
            <dd>
              <Link href={`/projects/${task.projectId}`} className="text-accent hover:underline">
                {task.projectName}
              </Link>
            </dd>
          </div>
        )}
      </dl>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Status</p>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s.value}
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await setTaskStatusAction(task.id, s.value);
                  if (res.ok) {
                    toast.success(res.message ?? "Updated");
                    onClose();
                  } else toast.error(res.error);
                })
              }
              className={cn(
                "rounded-lg border px-3 py-1.5 text-sm",
                task.status === s.value ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong hover:bg-subtle",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Opens the task editor when the URL contains ?task=<id> (used by notifications, search and dashboard links). */
export function TaskFromUrl({ task }: { task: TaskItem | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const close = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("task");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  return <TaskEditor task={task} onClose={close} />;
}

export function QuickAddTask({ customerId, projectId, placeholder = "Add a task and press Enter…" }: { customerId?: string; projectId?: string; placeholder?: string }) {
  return (
    <ActionForm action={quickAddTaskAction} resetOnSuccess className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:px-5">
      {customerId && <input type="hidden" name="customerId" value={customerId} />}
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <Plus className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
      <label className="sr-only" htmlFor={`qa-${customerId ?? projectId ?? "x"}`}>
        New task
      </label>
      <input
        id={`qa-${customerId ?? projectId ?? "x"}`}
        name="title"
        placeholder={placeholder}
        autoComplete="off"
        className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
      />
      <select name="due" aria-label="Due" defaultValue="" className="h-8 rounded-md border border-line bg-surface px-2 text-xs text-ink-2">
        <option value="">No date</option>
        <option value="today">Today</option>
        <option value="tomorrow">Tomorrow</option>
      </select>
      <SubmitButton size="sm" variant="secondary">
        Add
      </SubmitButton>
    </ActionForm>
  );
}

export function TaskBoard({ tasks, today }: { tasks: TaskItem[]; today: string }) {
  const app = useApp();
  const { overrides, change, pending } = useStatusChange();
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const withStatus = tasks.map((t) => ({ ...t, status: overrides[t.id] ?? t.status }));
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {STATUSES.map((col) => {
          const items = withStatus.filter((t) => t.status === col.value);
          return (
            <section key={col.value} aria-label={col.label} className="flex min-h-[200px] flex-col rounded-xl border border-line bg-subtle/60">
              <header className="flex items-center justify-between px-3 py-2.5">
                <h3 className="text-sm font-semibold">{col.label}</h3>
                <span className="tabular text-xs text-ink-3">{items.length}</span>
              </header>
              <ul className="flex-1 space-y-2 px-2 pb-2">
                {items.map((t) => {
                  const due = t.dueDate && t.status !== "completed" ? relativeDueLabel(t.dueDate, today) : null;
                  const canChange = app.can("tasks.manage") || t.assigneeId === app.userId || t.createdBy === app.userId;
                  return (
                    <li key={t.id} className="rounded-lg border border-line bg-surface p-3 shadow-card">
                      <button type="button" onClick={() => setEditing(tasks.find((x) => x.id === t.id)!)} className="block w-full text-start">
                        <span className="block text-sm font-medium text-ink">{t.title}</span>
                        {t.customerName && <span className="mt-0.5 block truncate text-xs text-ink-3">{t.customerName}</span>}
                      </button>
                      <div className="mt-2.5 flex items-center gap-2">
                        <StatusBadge kind="priority" value={t.priority} />
                        {due && <span className={cn("text-xs", due.tone === "danger" ? "font-medium text-danger" : "text-ink-3")}>{due.label}</span>}
                        <span className="ms-auto max-w-[45%] truncate text-xs text-ink-3">{t.assigneeName ?? ""}</span>
                      </div>
                      {canChange && (
                        <label className="mt-2 block">
                          <span className="sr-only">Status</span>
                          <select
                            value={t.status}
                            disabled={pending}
                            onChange={(e) => change(t.id, e.target.value, t.status)}
                            className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-xs text-ink-2"
                          >
                            {STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </li>
                  );
                })}
                {items.length === 0 && <li className="px-2 py-6 text-center text-xs text-ink-3">Nothing here</li>}
              </ul>
            </section>
          );
        })}
      </div>
      {pending && <Loader2 className="fixed end-6 bottom-24 h-5 w-5 animate-spin text-ink-3 md:bottom-6" aria-label="Saving" />}
      <TaskEditor task={editing} onClose={() => setEditing(null)} />
    </>
  );
}
