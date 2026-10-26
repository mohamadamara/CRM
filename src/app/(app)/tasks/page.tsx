import { Download, LayoutGrid, List } from "lucide-react";
import { requireCtx } from "@/server/session";
import { listTasks, getTask } from "@/server/tasks";
import { listAssignableMembers } from "@/server/team";
import { Card, LinkButton, PageHeader } from "@/components/ui/primitives";
import { FilterBar, FilterSelect, Pagination, Tabs, hrefWith } from "@/components/ui/navigation";
import { QuickAddTask, TaskBoard, TaskFromUrl, TaskList } from "@/components/tasks";
import { QuickActionButton } from "@/components/quick-action";
import { can } from "@/lib/permissions";
import { todayIn } from "@/lib/time";
import { pageOf } from "@/server/types";

export const metadata = { title: "Tasks" };

type SP = { view?: string; q?: string; assignee?: string; priority?: string; page?: string; layout?: string; task?: string; sort?: string };

export default async function TasksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const manage = can(ctx, "tasks.manage");
  const view = sp.view ?? (manage ? "all" : "mine");
  const board = sp.layout === "board";
  const today = todayIn(ctx.business.timezone);
  const params = { view, q: sp.q, assignee: sp.assignee, priority: sp.priority, sort: sp.sort, layout: sp.layout };

  const [result, members, openTask, counts] = await Promise.all([
    listTasks(ctx, {
      view: board ? (view === "completed" ? "completed" : view === "all" ? "board" : view) : view,
      q: sp.q,
      assignee: sp.assignee,
      priority: sp.priority,
      sort: sp.sort,
      page: board ? 1 : pageOf(sp.page),
      pageSize: board ? 200 : undefined,
    }),
    manage ? listAssignableMembers(ctx) : Promise.resolve([]),
    sp.task ? getTask(ctx, sp.task) : Promise.resolve(null),
    Promise.all([
      listTasks(ctx, { view: "today", pageSize: 1 }),
      listTasks(ctx, { view: "overdue", pageSize: 1 }),
      listTasks(ctx, { view: "mine", pageSize: 1 }),
    ]),
  ]);
  const [todayCount, overdueCount, mineCount] = counts.map((c) => c.total);

  const tab = (v: string, label: string, count?: number) => ({
    href: hrefWith("/tasks", { ...params, page: undefined }, { view: v }),
    label,
    active: view === v,
    count,
  });

  return (
    <>
      <PageHeader
        title="Tasks"
        description={manage ? "Everything your team needs to get done." : "Your tasks."}
        actions={
          <>
            <LinkButton href={hrefWith("/api/export/tasks", params, {})} prefetch={false} size="sm" variant="ghost">
              <Download className="h-4 w-4" /> Export
            </LinkButton>
            <QuickActionButton kind="task" variant="primary" size="sm">
              New task
            </QuickActionButton>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            tab("mine", "My tasks", mineCount),
            ...(manage ? [tab("all", "All open")] : []),
            tab("today", "Today", todayCount),
            tab("upcoming", "Upcoming"),
            tab("overdue", "Overdue", overdueCount),
            tab("completed", "Completed"),
          ]}
        />
        <div className="flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Layout">
          <LinkButton
            href={hrefWith("/tasks", params, { layout: undefined })}
            size="sm"
            variant={board ? "ghost" : "subtle"}
            aria-pressed={!board}
            className="border-0"
          >
            <List className="h-4 w-4" /> List
          </LinkButton>
          <LinkButton href={hrefWith("/tasks", params, { layout: "board" })} size="sm" variant={board ? "subtle" : "ghost"} aria-pressed={board} className="border-0">
            <LayoutGrid className="h-4 w-4" /> Board
          </LinkButton>
        </div>
      </div>
      <div className="mb-4">
        <FilterBar action="/tasks" q={sp.q} placeholder="Search tasks…" hidden={{ view, layout: sp.layout }}>
          {manage && (
            <FilterSelect
              name="assignee"
              value={sp.assignee}
              label="Anyone"
              options={[{ value: "none", label: "Unassigned" }, ...members.map((m) => ({ value: m.userId, label: m.name }))]}
            />
          )}
          <FilterSelect
            name="priority"
            value={sp.priority}
            label="Any priority"
            options={[
              { value: "urgent", label: "Urgent" },
              { value: "high", label: "High" },
              { value: "medium", label: "Medium" },
              { value: "low", label: "Low" },
            ]}
          />
          <FilterSelect
            name="sort"
            value={sp.sort}
            label="Sort: due date"
            options={[
              { value: "priority", label: "Sort: priority" },
              { value: "recent", label: "Sort: newest" },
              { value: "updated", label: "Sort: last updated" },
            ]}
          />
        </FilterBar>
      </div>

      {board ? (
        <TaskBoard tasks={result.rows} today={today} />
      ) : (
        <Card>
          {view !== "completed" && <QuickAddTask />}
          <TaskList
            tasks={result.rows}
            today={today}
            emptyTitle={view === "overdue" ? "Nothing overdue" : view === "today" ? "Nothing due today" : view === "completed" ? "No completed tasks yet" : "No tasks here"}
            emptyDescription={sp.q || sp.assignee || sp.priority ? "Try clearing the filters." : "Add one above, or use the New button."}
          />
          <Pagination base="/tasks" params={{ ...params }} page={result.page} pageSize={result.pageSize} total={result.total} />
        </Card>
      )}
      <TaskFromUrl task={openTask} />
    </>
  );
}
