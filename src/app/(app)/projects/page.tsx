import Link from "next/link";
import { Briefcase, LayoutGrid, List } from "lucide-react";
import { requireCtx } from "@/server/session";
import { listProjects } from "@/server/projects";
import { Card, EmptyState, LinkButton, PageHeader, Progress, Table, Td, Th } from "@/components/ui/primitives";
import { FilterBar, FilterSelect, hrefWith } from "@/components/ui/navigation";
import { QuickActionButton } from "@/components/quick-action";
import { StatusBadge } from "@/components/status";
import { ProjectBoard } from "./project-ui";
import { can } from "@/lib/permissions";
import { formatDate, todayIn } from "@/lib/time";

export const metadata = { title: "Jobs" };

type SP = { q?: string; status?: string; layout?: string; closed?: string };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const list = sp.layout === "list";
  const result = await listProjects(ctx, { q: sp.q, status: sp.status, includeClosed: list ? sp.closed === "1" : true });
  const today = todayIn(ctx.business.timezone);
  const params = { q: sp.q, status: sp.status, layout: sp.layout, closed: sp.closed };
  const boardRows = list ? result.rows : result.rows.filter((p) => p.status !== "cancelled");

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Projects and service jobs for your customers."
        actions={
          can(ctx, "projects.manage") ? (
            <QuickActionButton kind="project" variant="primary" size="sm">
              New job
            </QuickActionButton>
          ) : undefined
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterBar action="/projects" q={sp.q} placeholder="Search jobs…" hidden={{ layout: sp.layout }}>
          {list && (
            <FilterSelect
              name="status"
              value={sp.status}
              label="Open jobs"
              options={[
                { value: "planned", label: "Planned" },
                { value: "in_progress", label: "In progress" },
                { value: "waiting", label: "Waiting" },
                { value: "completed", label: "Completed" },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          )}
        </FilterBar>
        <div className="flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Layout">
          <LinkButton href={hrefWith("/projects", params, { layout: undefined })} size="sm" variant={list ? "ghost" : "subtle"} className="border-0" aria-pressed={!list}>
            <LayoutGrid className="h-4 w-4" /> Board
          </LinkButton>
          <LinkButton href={hrefWith("/projects", params, { layout: "list" })} size="sm" variant={list ? "subtle" : "ghost"} className="border-0" aria-pressed={list}>
            <List className="h-4 w-4" /> List
          </LinkButton>
        </div>
      </div>

      {result.rows.length === 0 && !sp.q ? (
        <Card>
          <EmptyState
            icon={<Briefcase />}
            title="No jobs yet"
            description="Use jobs to group the tasks, appointments, files and invoices for a piece of customer work."
            action={
              can(ctx, "projects.manage") ? (
                <QuickActionButton kind="project" variant="primary">
                  Create your first job
                </QuickActionButton>
              ) : undefined
            }
          />
        </Card>
      ) : list ? (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Job</Th>
                <Th>Customer</Th>
                <Th>Status</Th>
                <Th>Progress</Th>
                <Th>Due</Th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((p) => (
                <tr key={p.id} className="hover:bg-subtle/50">
                  <Td>
                    <Link href={`/projects/${p.id}`} className="font-medium hover:text-accent hover:underline">
                      {p.name}
                    </Link>
                  </Td>
                  <Td className="text-ink-2">{p.customerName ?? "—"}</Td>
                  <Td>
                    <StatusBadge kind="project" value={p.status} />
                  </Td>
                  <Td className="w-48">{p.totalTasks > 0 ? <Progress value={p.doneTasks} total={p.totalTasks} /> : <span className="text-xs text-ink-3">No tasks</span>}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{formatDate(p.dueDate, ctx.business.dateFormat) || "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="px-4 py-3 text-sm">
            <Link href={hrefWith("/projects", params, { closed: sp.closed === "1" ? undefined : "1" })} className="text-accent hover:underline">
              {sp.closed === "1" ? "Hide completed and cancelled" : "Include completed and cancelled"}
            </Link>
          </p>
        </Card>
      ) : (
        <ProjectBoard projects={boardRows} today={today} />
      )}
    </>
  );
}
