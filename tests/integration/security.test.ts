import { describe, expect, it, beforeAll } from "vitest";
import { makeOwner, addMember, reloadCtx, membershipIdOf } from "../helpers";
import { signIn, signUp, createSession, getSessionUser, deleteSession } from "@/server/auth";
import { loadCtx } from "@/server/business";
import { createCustomer, getCustomer, listCustomers, updateCustomer, setCustomerArchived } from "@/server/customers";
import { createTask, listTasks, setTaskStatus, updateTask, getTask } from "@/server/tasks";
import { createIncome, listIncome, createExpense } from "@/server/finance";
import { createInvoiceDraft } from "@/server/invoices";
import { setMemberStatus, updateMember, inviteMember } from "@/server/team";
import { globalSearch } from "@/server/search";
import { withTenant } from "@/server/db";
import type { Ctx } from "@/server/types";

describe("authentication", () => {
  it("signs up, signs in and manages sessions", async () => {
    const { userId } = await signUp(
      { name: "Sam", email: "Sam@Example.com", password: "good-password-1", businessName: "Sam's Salon", currency: "EUR", timezone: "Europe/Berlin" },
      "auth-test",
    );
    await expect(signIn("sam@example.com", "wrong-password-1", "auth-test")).rejects.toThrow(/incorrect/);
    await expect(signIn("nobody@example.com", "whatever-123", "auth-test")).rejects.toThrow(/incorrect/);
    const user = await signIn("SAM@example.com", "good-password-1", "auth-test");
    expect(user.id).toBe(userId);

    const { token } = await createSession(userId);
    expect((await getSessionUser(token))?.email).toBe("sam@example.com");
    expect(await getSessionUser(token + "x")).toBeNull();
    await deleteSession(token);
    expect(await getSessionUser(token)).toBeNull();
  });

  it("rejects weak passwords and duplicate emails", async () => {
    await expect(
      signUp({ name: "A", email: "a@example.com", password: "short", businessName: "B", currency: "USD", timezone: "UTC" }, "x1"),
    ).rejects.toThrow(/at least 10/);
    await signUp({ name: "A", email: "dup@example.com", password: "good-password-1", businessName: "B", currency: "USD", timezone: "UTC" }, "x2");
    await expect(
      signUp({ name: "A", email: "dup@example.com", password: "good-password-1", businessName: "B", currency: "USD", timezone: "UTC" }, "x3"),
    ).rejects.toThrow(/already exists/);
  });

  it("rate limits repeated failed logins for an account", async () => {
    await signUp({ name: "R", email: "rate@example.com", password: "good-password-1", businessName: "R", currency: "USD", timezone: "UTC" }, "rl");
    for (let i = 0; i < 8; i++) {
      await expect(signIn("rate@example.com", "bad-password-1", `ip-${i}`)).rejects.toThrow(/incorrect/);
    }
    await expect(signIn("rate@example.com", "good-password-1", "ip-9")).rejects.toThrow(/Too many attempts/);
  });
});

describe("tenant isolation (workflow F)", () => {
  let a: Ctx;
  let b: Ctx;
  let customerA: string;

  beforeAll(async () => {
    a = await makeOwner({ business: "Business A" });
    b = await makeOwner({ business: "Business B" });
    customerA = await createCustomer(a, { name: "Secret Customer", email: "secret@a.com" });
    await createIncome(a, { amount: "500", receivedOn: "2026-01-10", category: "Sales" });
  });

  it("keeps each business's records separate", async () => {
    expect((await listCustomers(a)).total).toBe(1);
    expect((await listCustomers(b)).total).toBe(0);
    expect((await listIncome(b)).total).toBe(0);
    expect(await globalSearch(b, "Secret")).toEqual([]);
  });

  it("does not leak a record when another business's id is used directly", async () => {
    expect(await getCustomer(b, customerA)).toBeNull();
    await expect(updateCustomer(b, customerA, { name: "Hacked" })).rejects.toThrow(/not found/);
    await expect(setCustomerArchived(b, customerA, true)).rejects.toThrow(/not found/);
    expect((await getCustomer(a, customerA))?.name).toBe("Secret Customer");
  });

  it("refuses to link another business's customer", async () => {
    await expect(createTask(b, { title: "Sneaky", customerId: customerA })).rejects.toThrow();
  });

  it("enforces isolation in the database even if the query forgets the business filter", async () => {
    const rows = await withTenant(b, (tx) => tx`select id from customers`);
    expect(rows).toHaveLength(0);
    const income = await withTenant(b, (tx) => tx`select id from income_records`);
    expect(income).toHaveLength(0);
    // Forging a context that claims business A's id while being user B gets nothing either.
    const forged: Ctx = { ...b, businessId: a.businessId };
    const forgedRows = await withTenant(forged, (tx) => tx`select id from customers`);
    expect(forgedRows).toHaveLength(0);
    await expect(
      withTenant(forged, (tx) => tx`insert into customers (business_id, name) values (${a.businessId}, 'Injected')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("never builds a context for a business the user doesn't belong to", async () => {
    const ctx = await loadCtx({ id: b.userId, name: "x", email: "x" }, a.businessId);
    expect(ctx).toBeNull();
  });

  it("blocks access to the users table (password hashes)", async () => {
    await expect(withTenant(a, (tx) => tx`select password_hash from users`)).rejects.toThrow(/permission denied/);
  });
});

describe("roles and permissions", () => {
  let owner: Ctx;
  let manager: Ctx;
  let financeManager: Ctx;
  let employee: Ctx;
  let otherEmployee: Ctx;
  let customerId: string;

  beforeAll(async () => {
    owner = await makeOwner();
    manager = await addMember(owner, "manager");
    financeManager = await addMember(owner, "manager", { finances: true, name: "Fiona Finance" });
    employee = await addMember(owner, "employee");
    otherEmployee = await addMember(owner, "employee", { name: "Other Employee" });
    customerId = await createCustomer(owner, { name: "Dana Cohen", phone: "050-1234567" });
  });

  it("employees cannot use money features, on the server and in the database", async () => {
    await expect(createIncome(employee, { amount: "10", receivedOn: "2026-01-01", category: "Sales" })).rejects.toThrow(/access/);
    await expect(listIncome(employee)).rejects.toThrow(/access/);
    await expect(createInvoiceDraft(employee, {})).rejects.toThrow(/access/);
    const raw = await withTenant(employee, (tx) => tx`select id from income_records`);
    expect(raw).toHaveLength(0);
    await expect(
      withTenant(employee, (tx) => tx`insert into expenses (business_id, amount_minor, currency, spent_on, created_by)
        values (${owner.businessId}, 100, 'USD', '2026-01-01', ${employee.userId})`),
    ).rejects.toThrow(/row-level security/);
  });

  it("managers see money only when the owner allows it", async () => {
    await expect(listIncome(manager)).rejects.toThrow(/access/);
    await expect(createExpense(financeManager, { amount: "20", spentOn: "2026-01-02", category: "Supplies" })).resolves.toBeTruthy();
    // Owner turns finance access off: it stops working immediately.
    await updateMember(owner, await membershipIdOf(owner, financeManager.userId), { role: "manager", canViewFinances: "" });
    const updated = await reloadCtx(financeManager);
    await expect(listIncome(updated)).rejects.toThrow(/access/);
    // Even a stale context that still claims access is refused by the database.
    const rows = await withTenant(financeManager, (tx) => tx`select id from expenses`);
    expect(rows).toHaveLength(0);
  });

  it("employees cannot create or edit customers, and only see customers they work for", async () => {
    await expect(createCustomer(employee, { name: "Nope" })).rejects.toThrow(/permission/);
    expect((await listCustomers(employee)).total).toBe(0);
    await createTask(owner, { title: "Clean Dana's office", assigneeId: employee.userId, customerId });
    expect((await listCustomers(employee)).rows.map((c) => c.name)).toEqual(["Dana Cohen"]);
    expect((await listCustomers(otherEmployee)).total).toBe(0);
  });

  it("employees see only their own tasks and can only change the status", async () => {
    const t1 = await createTask(owner, { title: "Assigned to employee", assigneeId: employee.userId });
    const t2 = await createTask(owner, { title: "Assigned to other", assigneeId: otherEmployee.userId });
    const visible = (await listTasks(employee)).rows.map((t) => t.id);
    expect(visible).toContain(t1);
    expect(visible).not.toContain(t2);
    expect(await getTask(employee, t2)).toBeNull();
    await expect(setTaskStatus(employee, t2, "completed")).rejects.toThrow(/not found/);

    await setTaskStatus(employee, t1, "completed");
    expect((await getTask(owner, t1))?.status).toBe("completed");

    await expect(updateTask(employee, t1, { title: "Renamed", assigneeId: employee.userId })).rejects.toThrow(/status/);
    // The database trigger blocks the same change if the service check were bypassed.
    await expect(withTenant(employee, (tx) => tx`update tasks set title = 'Renamed' where id = ${t1}`)).rejects.toThrow(/only change the status/);
  });

  it("employees can add tasks for themselves only", async () => {
    const own = await createTask(employee, { title: "Buy supplies" });
    expect((await getTask(owner, own))?.assigneeId).toBe(employee.userId);
    await expect(createTask(employee, { title: "For someone else", assigneeId: otherEmployee.userId })).rejects.toThrow(/yourself/);
  });

  it("only the owner manages the team", async () => {
    await expect(inviteMember(manager, { email: "x@example.com", role: "employee" }, "http://x")).rejects.toThrow(/owner/);
    await expect(setMemberStatus(manager, await membershipIdOf(owner, employee.userId), "inactive")).rejects.toThrow(/permission/);
  });

  it("deactivated members lose access immediately", async () => {
    const temp = await addMember(owner, "employee", { name: "Temp" });
    await setMemberStatus(owner, await membershipIdOf(owner, temp.userId), "inactive");
    expect(await reloadCtx(temp)).toBeNull();
    const rows = await withTenant(temp, (tx) => tx`select id from tasks`);
    expect(rows).toHaveLength(0);
  });

  it("the last owner cannot be removed", async () => {
    await expect(setMemberStatus(owner, await membershipIdOf(owner, owner.userId), "inactive")).rejects.toThrow(/own access/);
    await expect(
      updateMember(owner, await membershipIdOf(owner, owner.userId), { role: "manager" }),
    ).rejects.toThrow(/at least one active owner/);
  });
});
