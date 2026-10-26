"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { Archive, Pencil } from "lucide-react";
import { Progress } from "@/components/ui/primitives";
import { ConfirmButton, DialogButton } from "@/components/ui/actions";
import { useToast } from "@/components/ui/toast";
import { ProjectForm, type ProjectInitial } from "@/components/forms/record-forms";
import { StatusBadge } from "@/components/status";
import { useApp } from "@/components/app-context";
import { archiveProjectAction, setProjectStatusAction } from "@/app/actions/projects";
import { relativeDueLabel } from "@/lib/time";
import { cn } from "@/lib/cn";

export type ProjectCard = {
  id: string;
  name: string;
  status: string;
  priority: string;
  customerName: string | null;
  dueDate: string | null;
  totalTasks: number;
  doneTasks: number;
  members: { userId: string; name: string }[];
};

const COLUMNS = [
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting", label: "Waiting" },
  { value: "completed", label: "Completed" },
];

export function ProjectBoard({ projects, today }: { projects: ProjectCard[]; today: string }) {
  const app = useApp();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [overrides, setOverride] = useOptimistic<Record<string, string>, { id: string; status: string }>({}, (s, u) => ({ ...s, [u.id]: u.status }));
  const manage = app.can("projects.manage");
  const move = (id: string, status: string) =>
    start(async () => {
      setOverride({ id, status });
      const res = await setProjectStatusAction(id, status);
      if (res.ok) toast.success(res.message ?? "Moved");
      else toast.error(res.error);
    });
  const list = projects.map((p) => ({ ...p, status: overrides[p.id] ?? p.status }));
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((col) => {
        const items = list.filter((p) => p.status === col.value);
        return (
          <section key={col.value} aria-label={col.label} className="flex min-h-[220px] flex-col rounded-xl border border-line bg-subtle/60">
            <header className="flex items-center justify-between px-3 py-2.5">
              <h3 className="text-sm font-semibold">{col.label}</h3>
              <span className="tabular text-xs text-ink-3">{items.length}</span>
            </header>
            <ul className="flex-1 space-y-2 px-2 pb-2">
              {items.map((p) => {
                const due = p.dueDate && p.status !== "completed" ? relativeDueLabel(p.dueDate, today) : null;
                return (
                  <li key={p.id} className={cn("rounded-lg border border-line bg-surface p-3 shadow-card", pending && "transition-opacity")}>
                    <Link href={`/projects/${p.id}`} className="block">
                      <span className="block text-sm font-medium text-ink hover:text-accent">{p.name}</span>
                      {p.customerName && <span className="mt-0.5 block truncate text-xs text-ink-3">{p.customerName}</span>}
                    </Link>
                    {p.totalTasks > 0 && (
                      <div className="mt-2.5">
                        <Progress value={p.doneTasks} total={p.totalTasks} />
                      </div>
                    )}
                    <div className="mt-2 flex items-center gap-2 text-xs">
                      <StatusBadge kind="priority" value={p.priority} />
                      {due && <span className={due.tone === "danger" ? "font-medium text-danger" : "text-ink-3"}>{due.label}</span>}
                      <span className="ms-auto truncate text-ink-3">{p.members.map((m) => m.name.split(" ")[0]).join(", ")}</span>
                    </div>
                    {manage && (
                      <label className="mt-2 block">
                        <span className="sr-only">Move job</span>
                        <select
                          value={p.status}
                          onChange={(e) => move(p.id, e.target.value)}
                          className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-xs text-ink-2"
                        >
                          {[...COLUMNS, { value: "cancelled", label: "Cancelled" }].map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </li>
                );
              })}
              {items.length === 0 && <li className="px-2 py-6 text-center text-xs text-ink-3">No jobs</li>}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function ProjectHeaderActions({ initial }: { initial: ProjectInitial & { id: string; name: string } }) {
  const router = useRouter();
  return (
    <>
      <DialogButton label="Edit" icon={<Pencil className="h-4 w-4" />} title="Edit job" size="sm" dialogSize="lg">
        {(close) => <ProjectForm initial={initial} onCancel={close} onDone={close} />}
      </DialogButton>
      <ConfirmButton
        size="sm"
        variant="ghost"
        title={`Archive “${initial.name}”?`}
        description="The job is hidden from boards and pickers. Its tasks, invoices and files are kept."
        confirmLabel="Archive"
        run={() => archiveProjectAction(initial.id, true)}
        onDone={() => router.push("/projects")}
      >
        <Archive className="h-4 w-4" /> Archive
      </ConfirmButton>
    </>
  );
}

export function ProjectStatusSwitch({ id, status }: { id: string; status: string }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-ink-3">Status</span>
      <select
        defaultValue={status}
        disabled={pending}
        onChange={(e) => {
          const value = e.target.value;
          start(async () => {
            const res = await setProjectStatusAction(id, value);
            if (res.ok) toast.success(res.message ?? "Updated");
            else toast.error(res.error);
          });
        }}
        className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm"
      >
        {[...COLUMNS, { value: "cancelled", label: "Cancelled" }].map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
