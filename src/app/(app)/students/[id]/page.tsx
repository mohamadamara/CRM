import { notFound } from "next/navigation";
import { requirePermission } from "@/server/session";
import { getStudent, listWorkers } from "@/server/flow";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Stat, Table, Td, Th } from "@/components/ui/primitives";
import { EditStudentButton, RemoveLessonButton, RemovePaymentButton, StudentButtons } from "@/components/flow";
import { BalanceText } from "@/components/balance-text";
import { formatMoney, paymentMethodLabel, toDecimalString } from "@/lib/money";
import { formatDate } from "@/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const data = await getStudent(ctx, (await params).id);
  return { title: data?.student.name ?? "Student" };
}

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const { id } = await params;
  const [data, workers] = await Promise.all([getStudent(ctx, id), listWorkers(ctx)]);
  if (!data) notFound();
  const { student: s, lessons, payments } = data;
  const cur = s.currency.trim();
  const df = ctx.business.dateFormat;
  const totalLessons = lessons.reduce((a, l) => a + l.lessonCount, 0);

  return (
    <>
      <PageHeader
        back={{ href: "/students", label: "Students" }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {s.name}
            {s.status === "inactive" && <Badge>Stopped</Badge>}
          </span>
        }
        description={[s.phone, s.parentName && `Paid by ${s.parentName}`, `${formatMoney(s.lessonPriceMinor, cur)} per lesson`].filter(Boolean).join(" · ")}
        actions={
          <>
            <EditStudentButton
              initial={{
                id: s.id,
                name: s.name,
                phone: s.phone,
                parentName: s.parentName,
                lessonPrice: toDecimalString(s.lessonPriceMinor, cur),
                notes: s.notes,
                status: s.status,
              }}
            />
            <StudentButtons
              size="md"
              workers={workers.filter((w) => w.status === "active").map((w) => ({ id: w.id, name: w.name }))}
              student={{
                id: s.id,
                name: s.name,
                price: toDecimalString(s.lessonPriceMinor, cur),
                owes: s.balanceMinor > 0 ? formatMoney(s.balanceMinor, cur) : "",
              }}
            />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Lessons (all time)" value={totalLessons} hint={`${s.lessonsThisMonth} this month`} />
        <Stat label="Cost of lessons" value={formatMoney(s.lessonsTotalMinor, cur)} />
        <Stat label="Paid" value={formatMoney(s.paidTotalMinor, cur)} />
        <Stat label="Balance" value={<BalanceText minor={s.balanceMinor} currency={cur} />} />
      </div>

      {s.notes && <p className="mt-4 rounded-lg bg-subtle px-4 py-3 text-sm whitespace-pre-wrap text-ink-2">{s.notes}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Lessons" />
          {lessons.length === 0 ? (
            <EmptyState compact title="No lessons yet" description="Use “+ Lesson” after each lesson." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Details</Th>
                  <Th align="end">Amount</Th>
                  <Th align="end"> </Th>
                </tr>
              </thead>
              <tbody>
                {lessons.map((l) => (
                  <tr key={l.id}>
                    <Td className="whitespace-nowrap text-ink-2">{formatDate(l.lessonDate, df)}</Td>
                    <Td>
                      {l.lessonCount} × {formatMoney(l.priceMinor, l.currency.trim())}
                      {(l.workerName || l.notes) && <span className="block text-xs text-ink-3">{[l.workerName, l.notes].filter(Boolean).join(" · ")}</span>}
                    </Td>
                    <Td align="end" className="tabular font-medium">{formatMoney(l.lessonCount * l.priceMinor, l.currency.trim())}</Td>
                    <Td align="end">
                      <RemoveLessonButton id={l.id} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader title="Payments" />
          {payments.length === 0 ? (
            <EmptyState compact title="No payments yet" description="Use “Got paid” when the student pays you." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>How</Th>
                  <Th align="end">Amount</Th>
                  <Th align="end"> </Th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <Td className="whitespace-nowrap text-ink-2">{formatDate(p.receivedOn, df)}</Td>
                    <Td>
                      {paymentMethodLabel(p.paymentMethod)}
                      {p.description && <span className="block text-xs text-ink-3">{p.description}</span>}
                    </Td>
                    <Td align="end" className="tabular font-medium text-success">{formatMoney(p.amountMinor, p.currency.trim())}</Td>
                    <Td align="end">
                      <RemovePaymentButton id={p.id} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
