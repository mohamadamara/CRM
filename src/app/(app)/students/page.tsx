import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { requirePermission } from "@/server/session";
import { listStudents, listWorkers } from "@/server/flow";
import { Badge, Card, EmptyState, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { FilterBar, Tabs } from "@/components/ui/navigation";
import { AddStudentButton, StudentButtons } from "@/components/flow";
import { BalanceText } from "@/components/balance-text";
import { formatMoney, toDecimalString } from "@/lib/money";
import { formatDate } from "@/lib/time";

export const metadata = { title: "Students" };

type SP = { q?: string; status?: string; owing?: string };

export default async function StudentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("finance.view");
  const sp = await searchParams;
  const status = sp.status === "inactive" ? "inactive" : sp.status === "all" ? undefined : "active";
  const [all, workers] = await Promise.all([listStudents(ctx, { q: sp.q, status }), listWorkers(ctx)]);
  const rows = sp.owing === "1" ? all.filter((s) => s.balanceMinor > 0) : all;
  const cur = ctx.business.defaultCurrency;
  const df = ctx.business.dateFormat;
  const teachers = workers.filter((w) => w.status === "active").map((w) => ({ id: w.id, name: w.name }));
  const owe = all.reduce((a, s) => a + Math.max(0, s.balanceMinor), 0);
  const lessons = all.reduce((a, s) => a + s.lessonsThisMonth, 0);

  return (
    <>
      <PageHeader
        title="Students"
        description="Each student pays per lesson. Add the lessons you give and the money you get — the balance is worked out for you."
        actions={<AddStudentButton />}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Students" value={all.length} hint={status === "active" ? "Active now" : undefined} />
        <Stat label="Lessons this month" value={lessons} />
        <Stat label="Students owe you" value={formatMoney(owe, cur)} tone={owe > 0 ? "warning" : undefined} href="/students?owing=1" />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            { href: "/students", label: "Active", active: status === "active" && sp.owing !== "1" },
            { href: "/students?owing=1", label: "Owe money", active: sp.owing === "1" },
            { href: "/students?status=inactive", label: "Stopped", active: status === "inactive" },
            { href: "/students?status=all", label: "All", active: sp.status === "all" },
          ]}
        />
        <FilterBar action="/students" q={sp.q} placeholder="Search name or phone" hidden={{ status: sp.status, owing: sp.owing }} />
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<GraduationCap />}
            title={sp.q || sp.owing ? "No students match" : "No students yet"}
            description={sp.q || sp.owing ? undefined : "Add your first student with their price per lesson."}
            action={sp.q || sp.owing ? undefined : <AddStudentButton />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th align="end">Price / lesson</Th>
                <Th align="end">Lessons this month</Th>
                <Th align="end">Balance</Th>
                <Th align="end"> </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const c = s.currency.trim();
                return (
                  <tr key={s.id} className="hover:bg-subtle/50">
                    <Td>
                      <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                        {s.name}
                      </Link>
                      {s.status === "inactive" && <Badge className="ms-2">Stopped</Badge>}
                      <span className="block text-xs text-ink-3">
                        {[s.phone, s.parentName, s.lastLessonOn ? `last lesson ${formatDate(s.lastLessonOn, df)}` : null].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </Td>
                    <Td align="end" className="tabular">{formatMoney(s.lessonPriceMinor, c)}</Td>
                    <Td align="end" className="tabular">{s.lessonsThisMonth}</Td>
                    <Td align="end" className="whitespace-nowrap">
                      <BalanceText minor={s.balanceMinor} currency={c} />
                    </Td>
                    <Td align="end">
                      <StudentButtons
                        workers={teachers}
                        student={{
                          id: s.id,
                          name: s.name,
                          price: toDecimalString(s.lessonPriceMinor, c),
                          owes: s.balanceMinor > 0 ? formatMoney(s.balanceMinor, c) : "",
                        }}
                      />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
