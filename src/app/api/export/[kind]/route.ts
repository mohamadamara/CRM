import { NextResponse, type NextRequest } from "next/server";
import { getOptionalCtx } from "@/server/session";
import { exportCustomers } from "@/server/customers";
import { exportTasks, TASK_STATUS_LABELS, type TaskStatus } from "@/server/tasks";
import { listIncome, listExpenses } from "@/server/finance";
import { fromDatabaseError } from "@/lib/errors";
import { toCsv } from "@/lib/csv";
import { toDecimalString, paymentMethodLabel } from "@/lib/money";
import { todayIn } from "@/lib/time";

function csvResponse(name: string, body: string) {
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

const dateOnly = (v: string | undefined | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** CSV exports. Every export runs through the same permission checks and Row Level Security as the screens. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind === "customer-template") {
    return csvResponse(
      "customers-template.csv",
      toCsv(
        ["name", "phone", "email", "company", "address", "status", "tags", "notes"],
        [["Dana Cohen", "+972 50 123 4567", "dana@example.com", "Cohen Design", "12 Herzl St, Haifa", "active", "vip; monthly", "Prefers WhatsApp"]],
      ),
    );
  }
  const ctx = await getOptionalCtx();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q") ?? undefined;
  const stamp = todayIn(ctx.business.timezone);
  try {
    switch (kind) {
      case "customers": {
        const rows = await exportCustomers(ctx, { q, status: sp.get("status") ?? undefined, tag: sp.get("tag") ?? undefined, archived: sp.get("archived") === "1" });
        return csvResponse(
          `customers-${stamp}.csv`,
          toCsv(
            ["name", "phone", "email", "company", "address", "status", "tags", "notes", "created"],
            rows.map((c) => [c.name, c.phone, c.email, c.company, c.address, c.status, c.tags.join("; "), c.notes, new Date(c.createdAt).toISOString().slice(0, 10)]),
          ),
        );
      }
      case "tasks": {
        const rows = await exportTasks(ctx, { view: sp.get("view") ?? "all", q, assignee: sp.get("assignee") ?? undefined, priority: sp.get("priority") ?? undefined });
        return csvResponse(
          `tasks-${stamp}.csv`,
          toCsv(
            ["title", "status", "priority", "assignee", "due date", "customer", "job", "created", "completed", "notes"],
            rows.map((t) => [
              t.title,
              TASK_STATUS_LABELS[t.status as TaskStatus],
              t.priority,
              t.assigneeName,
              t.dueDate,
              t.customerName,
              t.projectName,
              new Date(t.createdAt).toISOString().slice(0, 10),
              t.completedAt ? new Date(t.completedAt).toISOString().slice(0, 10) : "",
              t.description,
            ]),
          ),
        );
      }
      case "income": {
        const res = await listIncome(ctx, { from: dateOnly(sp.get("from")), to: dateOnly(sp.get("to")), q, category: sp.get("category") ?? undefined, pageSize: 50000 });
        return csvResponse(
          `income-${stamp}.csv`,
          toCsv(
            ["date", "amount", "currency", "category", "customer", "invoice", "payment method", "reference", "description", "recorded by"],
            res.rows.map((r) => [r.receivedOn, toDecimalString(r.amountMinor, r.currency.trim()), r.currency.trim(), r.category, r.customerName, r.invoiceNumber, paymentMethodLabel(r.paymentMethod), r.reference, r.description, r.createdByName]),
          ),
        );
      }
      case "expenses": {
        const res = await listExpenses(ctx, { from: dateOnly(sp.get("from")), to: dateOnly(sp.get("to")), q, category: sp.get("category") ?? undefined, pageSize: 50000 });
        return csvResponse(
          `expenses-${stamp}.csv`,
          toCsv(
            ["date", "amount", "currency", "category", "supplier", "payment method", "job", "description", "receipts", "recorded by"],
            res.rows.map((r) => [r.spentOn, toDecimalString(r.amountMinor, r.currency.trim()), r.currency.trim(), r.category, r.supplier, paymentMethodLabel(r.paymentMethod), r.projectName, r.description, r.receiptCount, r.createdByName]),
          ),
        );
      }
      default:
        return NextResponse.json({ error: "Unknown export" }, { status: 404 });
    }
  } catch (err) {
    const e = fromDatabaseError(err);
    if (!e) console.error("[export]", err);
    return NextResponse.json({ error: e?.message ?? "Export failed" }, { status: e?.code === "forbidden" ? 403 : 400 });
  }
}
