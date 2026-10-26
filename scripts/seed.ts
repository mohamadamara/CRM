// Creates a demo business with realistic data for trying the app locally.
// Usage: npm run db:seed        (skips if the demo owner already exists)
//
// Demo accounts (local development only — change or remove before any real deployment):
//   Owner:    demo-owner@demo.test     password: demo-password-123
//   Manager:  demo-manager@demo.test   password: demo-password-123
//   Employee: demo-employee@demo.test  password: demo-password-123
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { signUp, createUserForInvite } from "@/server/auth";
import { loadCtx } from "@/server/business";
import { inviteMember, acceptInvitation } from "@/server/team";
import { createCustomer } from "@/server/customers";
import { createTask, setTaskStatus } from "@/server/tasks";
import { createAppointment } from "@/server/appointments";
import { createProject } from "@/server/projects";
import { createIncome, createExpense } from "@/server/finance";
import { createInvoiceDraft, issueInvoice, recordPayment } from "@/server/invoices";
import { addDays, todayIn } from "@/lib/time";
import { seedFlow } from "./seed-flow";

const PASSWORD = "demo-password-123";
const TZ = process.env.SEED_TIMEZONE || "Asia/Jerusalem";

async function main() {
  const [exists] = await db()`select 1 from users where email = 'demo-owner@demo.test'`;
  if (exists) {
    console.log("Demo data already exists (demo-owner@demo.test).");
    await seedFlow(TZ);
    return;
  }
  const { userId, businessId } = await signUp(
    { name: "Maya Levi", email: "demo-owner@demo.test", password: PASSWORD, businessName: "Bright Home Repairs", currency: "ILS", timezone: TZ },
    "seed",
  );
  await db()`update businesses set phone = '+972 3 555 0100', email = 'hello@brightrepairs.example', address = '14 Herzl St, Tel Aviv',
    tax_enabled = true, tax_name = 'VAT', tax_rate_bp = 1800, invoice_footer = 'Bank Leumi 10-800-123456 · Thank you for your business!'
    where id = ${businessId}`;
  const owner = (await loadCtx({ id: userId, name: "Maya Levi", email: "demo-owner@demo.test" }, businessId))!;

  const join = async (email: string, name: string, role: "manager" | "employee", finances = false) => {
    const inv = await inviteMember(owner, { email, role, canViewFinances: finances ? "on" : "" }, "http://localhost:3000");
    const id = await createUserForInvite({ name, email, password: PASSWORD });
    await acceptInvitation(inv.inviteUrl.split("/invite/")[1], { id, email, name });
    return (await loadCtx({ id, name, email }, businessId))!;
  };
  const manager = await join("demo-manager@demo.test", "Yossi Cohen", "manager", true);
  const employee = await join("demo-employee@demo.test", "Omar Haddad", "employee");

  const today = todayIn(TZ);
  const c = {
    dana: await createCustomer(owner, { name: "Dana Mizrahi", phone: "052-555-1234", email: "dana@example.com", status: "active", tags: "vip, apartment", address: "8 Dizengoff St, Tel Aviv" }),
    garage: await createCustomer(owner, { name: "Khalil Garage", phone: "+972 54 777 8899", email: "office@khalil.example", company: "Khalil Garage Ltd", status: "active", tags: "business" }),
    cafe: await createCustomer(owner, { name: "Café Shalom", phone: "03-555-7788", status: "active", tags: "business, monthly", notes: "Maintenance contract — first Monday of each month." }),
    lead: await createCustomer(owner, { name: "Noa Ben-David", phone: "050-123-9876", status: "lead", notes: "Asked for a quote for bathroom tiles." }),
  };

  const kitchen = await createProject(owner, {
    name: "Kitchen renovation",
    customerId: c.dana,
    status: "in_progress",
    priority: "high",
    startDate: addDays(today, -10),
    dueDate: addDays(today, 12),
    price: "18500",
    memberIds: [employee.userId, manager.userId],
  });
  await createProject(owner, { name: "Monthly maintenance", customerId: c.cafe, status: "planned", memberIds: [employee.userId] });

  const t1 = await createTask(owner, { title: "Remove old cabinets", projectId: kitchen, customerId: c.dana, assigneeId: employee.userId, dueDate: addDays(today, -3) });
  await setTaskStatus(employee, t1, "completed");
  await createTask(owner, { title: "Install new sink", projectId: kitchen, customerId: c.dana, assigneeId: employee.userId, dueDate: today, priority: "high" });
  await createTask(owner, { title: "Order countertop", projectId: kitchen, customerId: c.dana, assigneeId: manager.userId, dueDate: addDays(today, -1), priority: "urgent" });
  await createTask(owner, { title: "Send quote for bathroom tiles", customerId: c.lead, assigneeId: manager.userId, dueDate: addDays(today, 2) });
  await createTask(owner, { title: "Buy sealant and screws", dueDate: addDays(today, 1) });

  await createAppointment(owner, { title: "Site visit", customerId: c.lead, employeeId: manager.userId, date: addDays(today, 1), startTime: "10:00", endTime: "11:00", allowOutsideHours: "on" });
  await createAppointment(owner, { title: "Sink installation", customerId: c.dana, employeeId: employee.userId, projectId: kitchen, date: today, startTime: "13:00", endTime: "15:30", allowOutsideHours: "on" });
  await createAppointment(owner, { title: "Monthly check", customerId: c.cafe, employeeId: employee.userId, date: addDays(today, 3), startTime: "08:30", endTime: "09:30", allowOutsideHours: "on" });

  await createExpense(owner, { amount: "1240.50", spentOn: addDays(today, -6), category: "Supplies", supplier: "Home Center", projectId: kitchen });
  await createExpense(owner, { amount: "320", spentOn: addDays(today, -2), category: "Transport & fuel", supplier: "Paz" });
  await createIncome(owner, { amount: "450", receivedOn: addDays(today, -4), category: "Services", customerId: c.garage, paymentMethod: "cash", description: "Door repair" });

  const deposit = await createInvoiceDraft(owner, {
    customerId: c.dana,
    projectId: kitchen,
    issueDate: addDays(today, -9),
    dueDate: addDays(today, -2),
    currency: "ILS",
    taxRate: "18",
    items: [{ description: "Kitchen renovation — 40% deposit", quantity: "1", unitPrice: "7400" }],
  });
  await issueInvoice(owner, deposit);
  await recordPayment(owner, deposit, { amount: "5000", receivedOn: addDays(today, -5), paymentMethod: "bank_transfer", reference: "TRX-88213", idempotencyKey: randomUUID() });

  const cafeInv = await createInvoiceDraft(owner, {
    customerId: c.cafe,
    issueDate: addDays(today, -1),
    dueDate: addDays(today, 13),
    currency: "ILS",
    taxRate: "18",
    items: [
      { description: "Monthly maintenance visit", quantity: "1", unitPrice: "650" },
      { description: "Replacement parts", quantity: "3", unitPrice: "45.90" },
    ],
  });
  await issueInvoice(owner, cafeInv);
  await createInvoiceDraft(owner, {
    customerId: c.garage,
    issueDate: today,
    dueDate: addDays(today, 14),
    currency: "ILS",
    taxRate: "18",
    items: [{ description: "Electrical inspection", quantity: "2.5", unitPrice: "220" }],
  });

  await seedFlow(TZ);
  console.log("Demo business 'Bright Home Repairs' created. Sign in as demo-owner@demo.test (see scripts/seed.ts for passwords).");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db().end());
