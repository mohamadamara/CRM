import { describe, expect, it, beforeAll } from "vitest";
import { makeOwner, addMember, key } from "../helpers";
import {
  createCustomer,
  getCustomerOverview,
  listCustomers,
  setCustomerArchived,
  updateCustomer,
  previewCustomerImport,
  commitCustomerImport,
  exportCustomers,
  findPossibleDuplicates,
} from "@/server/customers";
import { createTask, listTasks, setTaskStatus, getTask, quickAddTask } from "@/server/tasks";
import { createAppointment, setAppointmentStatus, listAppointments } from "@/server/appointments";
import { createProject, getProjectDetail } from "@/server/projects";
import { createExpense, createIncome, archiveIncome, listIncome, monthlySummary, updateIncome } from "@/server/finance";
import {
  createInvoiceDraft,
  issueInvoice,
  recordPayment,
  getInvoice,
  voidInvoice,
  updateInvoiceDraft,
  discardInvoiceDraft,
} from "@/server/invoices";
import { getDashboard } from "@/server/dashboard";
import { getReports } from "@/server/reports";
import { uploadDocument, readDocument, listDocuments } from "@/server/documents";
import { listNotifications, runScheduledNotifications } from "@/server/notifications";
import { db, withTenant } from "@/server/db";
import { parseCsv } from "@/lib/csv";
import { todayIn, addDays } from "@/lib/time";
import type { Ctx } from "@/server/types";

describe("workflow A — new customer with a linked task", () => {
  it("creates, lists, links a task and shows it in the timeline", async () => {
    const owner = await makeOwner();
    const id = await createCustomer(owner, { name: "Dana Cohen", phone: "+972 50-123-4567", email: "Dana@Example.com", tags: "vip, office" });
    const list = await listCustomers(owner, { q: "dana" });
    expect(list.rows.map((c) => c.id)).toEqual([id]);
    expect(list.rows[0].email).toBe("dana@example.com");
    expect(list.rows[0].tags).toEqual(["vip", "office"]);
    expect((await listCustomers(owner, { q: "5012345" })).total).toBe(1); // phone digits search
    expect((await listCustomers(owner, { tag: "vip" })).total).toBe(1);

    const taskId = await createTask(owner, { title: "Send quote", customerId: id, dueDate: todayIn("UTC") });
    const overview = await getCustomerOverview(owner, id);
    expect(overview!.tasks.map((t) => t.id)).toContain(taskId);
    expect(overview!.timeline.map((e) => e.eventType)).toEqual(expect.arrayContaining(["customer.created", "task.created"]));
    expect((await listTasks(owner, { view: "today" })).rows.map((t) => t.id)).toContain(taskId);
  });

  it("validates input, detects duplicates, edits, archives and restores", async () => {
    const owner = await makeOwner();
    await expect(createCustomer(owner, { name: "" })).rejects.toThrow(/Name is required/);
    await expect(createCustomer(owner, { name: "X", email: "not-an-email" })).rejects.toThrow(/valid email/);
    await expect(createCustomer(owner, { name: "X", phone: "abc" })).rejects.toThrow(/phone/);
    const id = await createCustomer(owner, { name: "Yossi", phone: "050 111 2222" });
    // Customers without email or phone are fine
    await createCustomer(owner, { name: "Walk-in" });
    await expect(createCustomer(owner, { name: "Other name", phone: "0501112222" })).rejects.toThrow(/duplicate of Yossi/);
    expect(await findPossibleDuplicates(owner, { name: "yossi" })).toHaveLength(1);
    await createCustomer(owner, { name: "Other name", phone: "0501112222" }, { allowDuplicate: true });

    await updateCustomer(owner, id, { name: "Yossi Levi", phone: "050 111 2222", status: "inactive" });
    expect((await listCustomers(owner, { status: "inactive" })).rows[0].name).toBe("Yossi Levi");
    await setCustomerArchived(owner, id, true);
    expect((await listCustomers(owner)).rows.map((c) => c.id)).not.toContain(id);
    expect((await listCustomers(owner, { archived: true })).rows.map((c) => c.id)).toContain(id);
    await setCustomerArchived(owner, id, false);
    expect((await listCustomers(owner)).rows.map((c) => c.id)).toContain(id);
  });
});

describe("workflow E — spreadsheet migration", () => {
  it("previews, reports errors, skips duplicates, imports atomically and exports again", async () => {
    const owner = await makeOwner();
    await createCustomer(owner, { name: "Existing Person", email: "existing@example.com" });
    const csv = [
      "Full Name,Mobile,E-mail,Company,Status,Tags,Notes",
      "Alice Smith,+1 555 0100,alice@example.com,Alice Co,active,vip;office,Prefers mornings",
      ",555 0101,nobody@example.com,,,,",
      "Bob Bad Email,,bob@,,,,",
      "Existing Again,,existing@example.com,,,,",
      "Carol,055-7654321,,,lead,,",
      "Carol Copy,055-7654321,,,,,",
      "Dave,,,,unknownstatus,,",
    ].join("\n");
    const preview = await previewCustomerImport(owner, csv);
    expect(preview.mapping).toMatchObject({ name: 0, phone: 1, email: 2, company: 3, status: 4, tags: 5, notes: 6 });
    expect(preview.rows).toHaveLength(7);
    expect(preview.errorCount).toBe(3); // missing name, bad email, unknown status
    expect(preview.rows[1].errors[0]).toMatch(/Name is missing/);
    expect(preview.rows[2].errors[0]).toMatch(/not a valid email/);
    expect(preview.duplicateCount).toBe(2); // existing email + repeated phone within the file
    expect(preview.rows[3].duplicateOf).toBe("Existing Person");

    const outcome = await commitCustomerImport(owner, csv, preview.mapping, "skip");
    expect(outcome.imported).toBe(2); // Alice, Carol
    expect(outcome.skippedDuplicates).toBe(2);
    expect(outcome.rejected.map((r) => r.line)).toEqual([3, 4, 8]); // nothing silently discarded
    const all = await listCustomers(owner, { sort: "name" });
    expect(all.rows.map((c) => c.name)).toEqual(["Alice Smith", "Carol", "Existing Person"]);
    expect(all.rows[0].tags).toEqual(["vip", "office"]);

    const exported = await exportCustomers(owner, {});
    expect(exported).toHaveLength(3);
  });

  it("requires a name column", async () => {
    const owner = await makeOwner();
    const preview = await previewCustomerImport(owner, "foo,bar\n1,2\n");
    expect(preview.mapping.name).toBeUndefined();
    await expect(commitCustomerImport(owner, "foo,bar\n1,2\n", {}, "skip")).rejects.toThrow(/name/);
  });

  it("parses what the app exports", () => {
    expect(parseCsv('﻿name,email\r\n"Smith, J",j@x.com\r\n').rows[0]).toEqual(["Smith, J", "j@x.com"]);
  });
});

describe("workflow B — employee operations", () => {
  it("assigns, notifies, completes and shows the activity to the owner", async () => {
    const owner = await makeOwner();
    const employee = await addMember(owner, "employee");
    const taskId = await createTask(owner, { title: "Fix the sink", assigneeId: employee.userId, priority: "high" });
    const notes = await listNotifications(employee);
    expect(notes.unread).toBe(1);
    expect(notes.items[0].title).toMatch(/Fix the sink/);
    expect((await listTasks(employee, { view: "mine" })).rows.map((t) => t.id)).toEqual([taskId]);
    await setTaskStatus(employee, taskId, "in_progress");
    await setTaskStatus(employee, taskId, "completed");
    const done = await getTask(owner, taskId);
    expect(done!.status).toBe("completed");
    expect(done!.completedAt).toBeInstanceOf(Date);
    // reopen
    await setTaskStatus(owner, taskId, "todo");
    expect((await getTask(owner, taskId))!.completedAt).toBeNull();
    const events = await withTenant(owner, (tx) => tx<{ eventType: string; actorId: string }[]>`
      select event_type, actor_id from activity_events where entity_id = ${taskId} order by created_at`);
    expect(events.map((e) => e.eventType)).toEqual(["task.created", "task.status_changed", "task.completed", "task.status_changed"]);
    expect(events[2].actorId).toBe(employee.userId);
  });
});

describe("workflow C — job, appointment and progress", () => {
  let owner: Ctx;
  let employee: Ctx;
  beforeAll(async () => {
    owner = await makeOwner({ timezone: "Asia/Jerusalem" });
    employee = await addMember(owner, "employee");
  });

  it("links customer, employee, appointment and tasks and reports progress", async () => {
    const customerId = await createCustomer(owner, { name: "Office Park" });
    const projectId = await createProject(owner, {
      name: "Deep clean",
      customerId,
      memberIds: [employee.userId],
      price: "1200",
      status: "in_progress",
    });
    const apptId = await createAppointment(owner, {
      title: "Site visit",
      customerId,
      employeeId: employee.userId,
      projectId,
      date: "2026-11-02",
      startTime: "09:00",
      endTime: "10:30",
    });
    const t1 = await createTask(owner, { title: "Windows", projectId, customerId, assigneeId: employee.userId });
    await createTask(owner, { title: "Floors", projectId, customerId, assigneeId: employee.userId });
    await setTaskStatus(employee, t1, "completed");

    const detail = await getProjectDetail(owner, projectId);
    expect(detail!.project.totalTasks).toBe(2);
    expect(detail!.project.doneTasks).toBe(1);
    expect(detail!.project.priceMinor).toBe(120000);
    expect(detail!.appointments.map((a) => a.id)).toEqual([apptId]);
    // Employee is on the job, so they can see it and the customer
    expect(await getProjectDetail(employee, projectId)).not.toBeNull();
    const overview = await getCustomerOverview(owner, customerId);
    expect(overview!.projects[0]).toMatchObject({ totalTasks: 2, doneTasks: 1 });
    // Stored in UTC, interpreted in the business timezone (Israel is UTC+2 in November)
    const [appt] = await listAppointments(owner, { from: "2026-11-02", to: "2026-11-02" });
    expect(appt.startsAt.toISOString()).toBe("2026-11-02T07:00:00.000Z");
    expect((await listAppointments(employee, { from: "2026-11-01", to: "2026-11-30" })).length).toBe(1);
  });

  it("prevents double booking and invalid ranges", async () => {
    const base = { title: "Job", employeeId: employee.userId, date: "2026-11-10" };
    await createAppointment(owner, { ...base, startTime: "10:00", endTime: "11:00" });
    await expect(createAppointment(owner, { ...base, startTime: "10:30", endTime: "11:30" })).rejects.toThrow(/already has/);
    await expect(createAppointment(owner, { ...base, startTime: "11:00", endTime: "11:00" })).rejects.toThrow(/after the start/);
    // Back-to-back is fine
    const next = await createAppointment(owner, { ...base, startTime: "11:00", endTime: "12:00" });
    // Cancelling frees the slot
    await setAppointmentStatus(owner, next, "cancelled");
    await createAppointment(owner, { ...base, startTime: "11:15", endTime: "11:45" });
    // ...and the cancelled one can't be restored into a conflict
    await expect(setAppointmentStatus(owner, next, "scheduled")).rejects.toThrow(/already has/);
    // Database constraint is the last line of defence
    await expect(
      withTenant(owner, (tx) => tx`
        insert into appointments (business_id, title, employee_id, starts_at, ends_at, created_by)
        values (${owner.businessId}, 'raw', ${employee.userId}, '2026-11-10T08:10:00Z', '2026-11-10T08:20:00Z', ${owner.userId})`),
    ).rejects.toThrow(/appointments_no_double_booking/);
  });

  it("respects business hours unless overridden", async () => {
    const strict = await makeOwner();
    await db()`update businesses set operating_hours = ${db().json({ 1: { open: "09:00", close: "17:00" } })} where id = ${strict.businessId}`;
    const ctx = { ...strict, business: { ...strict.business, operatingHours: { 1: { open: "09:00", close: "17:00" } } } };
    // 2026-11-02 is a Monday
    await expect(createAppointment(ctx, { title: "Late", date: "2026-11-02", startTime: "18:00", endTime: "19:00" })).rejects.toThrow(/business hours/);
    await expect(createAppointment(ctx, { title: "Sunday", date: "2026-11-01", startTime: "10:00", endTime: "11:00" })).rejects.toThrow(/business hours/);
    await expect(
      createAppointment(ctx, { title: "Late", date: "2026-11-02", startTime: "18:00", endTime: "19:00", allowOutsideHours: "on" }),
    ).resolves.toBeTruthy();
  });
});

describe("workflow D — money", () => {
  let owner: Ctx;
  let customerId: string;
  beforeAll(async () => {
    owner = await makeOwner();
    customerId = await createCustomer(owner, { name: "Big Client" });
  });

  it("issues, takes partial and full payment and keeps every number consistent", async () => {
    const today = todayIn("UTC");
    await createExpense(owner, { amount: "150.25", spentOn: today, category: "Supplies", supplier: "Hardware store" });
    await createIncome(owner, { amount: "80", receivedOn: today, category: "Sales" });

    const invoiceId = await createInvoiceDraft(owner, {
      customerId,
      issueDate: today,
      dueDate: addDays(today, 14),
      currency: "USD",
      discount: "10",
      items: [
        { description: "Cleaning", quantity: "3", unitPrice: "100" },
        { description: "Materials", quantity: "1.5", unitPrice: "20" },
      ],
    });
    let inv = await getInvoice(owner, invoiceId);
    expect(inv).toMatchObject({ status: "draft", number: null, subtotalMinor: 33000, discountMinor: 1000, totalMinor: 32000 });

    // A draft is not money owed or received
    let dash = await getDashboard(owner, { from: today, to: today });
    expect(dash.finance!.revenue).toEqual([{ currency: "USD", amountMinor: 8000 }]);
    expect(dash.finance!.outstanding).toEqual([]);

    const number = await issueInvoice(owner, invoiceId);
    expect(number).toBe("INV-1001");
    dash = await getDashboard(owner, { from: today, to: today });
    expect(dash.finance!.outstanding).toEqual([{ currency: "USD", amountMinor: 32000 }]);
    // Issuing is not collecting
    expect(dash.finance!.revenue).toEqual([{ currency: "USD", amountMinor: 8000 }]);

    await expect(recordPayment(owner, invoiceId, { amount: "400", receivedOn: today, idempotencyKey: key() })).rejects.toThrow(/balance due/);
    await expect(recordPayment(owner, invoiceId, { amount: "0", receivedOn: today, idempotencyKey: key() })).rejects.toThrow(/greater than zero/);

    const k = key();
    const p1 = await recordPayment(owner, invoiceId, { amount: "120", receivedOn: today, paymentMethod: "cash", idempotencyKey: k });
    expect(p1).toMatchObject({ duplicate: false, status: "partially_paid", balanceMinor: 20000 });
    // The same submission again (double click / retry) does not record a second payment
    const again = await recordPayment(owner, invoiceId, { amount: "120", receivedOn: today, paymentMethod: "cash", idempotencyKey: k });
    expect(again.duplicate).toBe(true);
    inv = await getInvoice(owner, invoiceId);
    expect(inv!.amountPaidMinor).toBe(12000);
    expect(inv!.payments).toHaveLength(1);

    const p2 = await recordPayment(owner, invoiceId, { amount: "200", receivedOn: today, idempotencyKey: key() });
    expect(p2).toMatchObject({ status: "paid", balanceMinor: 0 });
    await expect(recordPayment(owner, invoiceId, { amount: "1", receivedOn: today, idempotencyKey: key() })).rejects.toThrow(/already fully paid/);

    dash = await getDashboard(owner, { from: today, to: today });
    expect(dash.finance!.revenue).toEqual([{ currency: "USD", amountMinor: 8000 + 32000 }]); // payments counted once, via income
    expect(dash.finance!.expenses).toEqual([{ currency: "USD", amountMinor: 15025 }]);
    expect(dash.finance!.outstanding).toEqual([]);
    const income = await listIncome(owner);
    expect(income.totals).toEqual([{ currency: "USD", totalMinor: 40000 }]);
    const summary = await monthlySummary(owner, today.slice(0, 8) + "01", today);
    expect(summary).toEqual([{ month: today.slice(0, 7), currency: "USD", incomeMinor: 40000, expenseMinor: 15025 }]);
    const reports = await getReports(owner, today, today);
    expect(reports.invoicedInPeriod).toEqual([{ currency: "USD", invoicedMinor: 32000, count: 1 }]);
  });

  it("protects issued invoices and voiding rules", async () => {
    const today = todayIn("UTC");
    const draft = { customerId, issueDate: today, dueDate: today, currency: "USD", items: [{ description: "Work", quantity: "1", unitPrice: "50" }] };
    const id = await createInvoiceDraft(owner, draft);
    await updateInvoiceDraft(owner, id, { ...draft, items: [{ description: "Work", quantity: "2", unitPrice: "50" }] });
    expect((await getInvoice(owner, id))!.totalMinor).toBe(10000);
    await issueInvoice(owner, id);
    await expect(updateInvoiceDraft(owner, id, draft)).rejects.toThrow(/Only draft/);
    await expect(discardInvoiceDraft(owner, id)).rejects.toThrow(/can't be deleted/);
    // Database triggers block tampering even with direct SQL
    await expect(withTenant(owner, (tx) => tx`update invoices set total_minor = 1, subtotal_minor = 1 where id = ${id}`)).rejects.toThrow(/cannot be edited/);
    await expect(withTenant(owner, (tx) => tx`update invoice_items set unit_price_minor = 1 where invoice_id = ${id}`)).rejects.toThrow(/cannot be changed/);
    await expect(withTenant(owner, (tx) => tx`delete from income_records`)).rejects.toThrow();

    // Partially paid invoices can't be voided until the payment is voided
    await recordPayment(owner, id, { amount: "30", receivedOn: today, idempotencyKey: key() });
    await expect(voidInvoice(owner, id, "Customer cancelled")).rejects.toThrow(/Void those payments first/);
    const paymentId = (await getInvoice(owner, id))!.payments[0].id;
    await expect(updateIncome(owner, paymentId, { amount: "1", receivedOn: today, category: "Sales" })).rejects.toThrow(/invoice payment/);
    await archiveIncome(owner, paymentId, "Bounced check");
    expect(await getInvoice(owner, id)).toMatchObject({ status: "issued", amountPaidMinor: 0 });
    await voidInvoice(owner, id, "Customer cancelled");
    expect((await getInvoice(owner, id))!.status).toBe("void");
    await expect(recordPayment(owner, id, { amount: "1", receivedOn: today, idempotencyKey: key() })).rejects.toThrow(/void/);
  });

  it("gives every issued invoice a unique number, even when issued concurrently", async () => {
    const today = todayIn("UTC");
    const ids = await Promise.all(
      Array.from({ length: 6 }, () =>
        createInvoiceDraft(owner, { customerId, issueDate: today, dueDate: today, currency: "USD", items: [{ description: "x", quantity: "1", unitPrice: "1" }] }),
      ),
    );
    const numbers = await Promise.all(ids.map((id) => issueInvoice(owner, id)));
    expect(new Set(numbers).size).toBe(6);
  });

  it("keeps currencies separate", async () => {
    const other = await makeOwner({ currency: "ILS" });
    const today = todayIn("UTC");
    await createIncome(other, { amount: "100", receivedOn: today, category: "Sales" });
    await createIncome(other, { amount: "50", currency: "USD", receivedOn: today, category: "Sales" });
    const dash = await getDashboard(other, { from: today, to: today });
    expect(dash.finance!.revenue).toEqual([
      { currency: "ILS", amountMinor: 10000 },
      { currency: "USD", amountMinor: 5000 },
    ]);
  });
});

describe("documents", () => {
  const pdf = Buffer.from("%PDF-1.4\n%test\n");
  it("stores privately and only authorised members can read", async () => {
    const owner = await makeOwner();
    const employee = await addMember(owner, "employee");
    const customerId = await createCustomer(owner, { name: "Doc Customer" });
    const docId = await uploadDocument(owner, { name: "contract.pdf", type: "application/pdf", data: pdf }, { customerId });
    expect((await readDocument(owner, docId)).data.equals(pdf)).toBe(true);
    // Employee has no work for this customer -> cannot read the file
    await expect(readDocument(employee, docId)).rejects.toThrow(/not found/);
    await createTask(owner, { title: "Read contract", customerId, assigneeId: employee.userId });
    expect((await readDocument(employee, docId)).fileName).toBe("contract.pdf");

    const expenseId = (await createExpense(owner, { amount: "5", spentOn: "2026-01-01", category: "Supplies" })).id;
    const receipt = await uploadDocument(owner, { name: "receipt.pdf", type: "application/pdf", data: pdf }, { expenseId });
    await expect(readDocument(employee, receipt)).rejects.toThrow(/not found/);
    await expect(uploadDocument(employee, { name: "r.pdf", type: "application/pdf", data: pdf }, { expenseId })).rejects.toThrow(/permission/);

    const other = await makeOwner();
    await expect(readDocument(other, docId)).rejects.toThrow(/not found/);
    expect((await listDocuments(other)).total).toBe(0);
  });

  it("rejects disallowed or disguised files", async () => {
    const owner = await makeOwner();
    await expect(uploadDocument(owner, { name: "run.exe", type: "application/octet-stream", data: Buffer.from("MZ") }, {})).rejects.toThrow(/isn't allowed/);
    await expect(uploadDocument(owner, { name: "fake.pdf", type: "application/pdf", data: Buffer.from("<html>") }, {})).rejects.toThrow(/doesn't match/);
    await expect(uploadDocument(owner, { name: "big.pdf", type: "application/pdf", data: Buffer.alloc(11 * 1024 * 1024) }, {})).rejects.toThrow(/10 MB/);
  });
});

describe("scheduled notifications", () => {
  it("creates reminders once and is safe to run repeatedly", async () => {
    const owner = await makeOwner();
    const employee = await addMember(owner, "employee");
    await createTask(owner, { title: "Late task", assigneeId: employee.userId, dueDate: "2020-01-01" });
    const before = (await listNotifications(employee)).items.length;
    await runScheduledNotifications();
    await runScheduledNotifications();
    const after = await listNotifications(employee);
    expect(after.items.filter((n) => n.kind === "task.overdue")).toHaveLength(1);
    expect(after.items.length).toBe(before + 1);
  });

  it("quick-adds a task due tomorrow", async () => {
    const owner = await makeOwner();
    const id = await quickAddTask(owner, "Call supplier", "tomorrow");
    expect((await getTask(owner, id))!.dueDate).toBe(addDays(todayIn("UTC"), 1));
  });
});
