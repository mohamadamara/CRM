// Demo data for the money-flow pages: students paying per lesson, workers on a salary, rent and bills,
// and the owner's own money. Called by scripts/seed.ts; skips when the demo business already has students.
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { loadCtx } from "@/server/business";
import { addLessons, addOwnerMoney, recordPayout, recordStudentPayment, saveBill, saveStudent, saveWorker } from "@/server/flow";
import { addDays, addMonths, todayIn } from "@/lib/time";

export async function seedFlow(timezone: string) {
  const [owner] = await db()<{ id: string; name: string; email: string; businessId: string }[]>`
    select u.id, u.name, u.email, m.business_id from users u join memberships m on m.user_id = u.id
    where u.email = 'demo-owner@demo.test' and m.role = 'owner' limit 1`;
  if (!owner) return;
  const [has] = await db()`select 1 from students where business_id = ${owner.businessId} limit 1`;
  if (has) {
    console.log("Money-flow demo data already exists. Nothing to do.");
    return;
  }
  const ctx = (await loadCtx(owner, owner.businessId))!;
  const today = todayIn(timezone);
  const thisMonth = today.slice(0, 7);
  const lastMonthStart = addMonths(today.slice(0, 8) + "01", -1);
  const lastMonth = lastMonthStart.slice(0, 7);

  const sara = await saveWorker(ctx, null, { name: "Sara Khoury", jobTitle: "Math teacher", salary: "6500", payDay: "10", startDate: addMonths(lastMonthStart, -3), phone: "052-111-2233" });
  const adam = await saveWorker(ctx, null, { name: "Adam Peretz", jobTitle: "English teacher", salary: "5200", payDay: "10", startDate: addMonths(lastMonthStart, -2) });
  const lina = await saveWorker(ctx, null, { name: "Lina Nasser", jobTitle: "Secretary", salary: "3800", payDay: "1", startDate: lastMonthStart });

  const rent = await saveBill(ctx, null, { name: "Rent – classroom", category: "Rent", amount: "4500", dueDay: "1" });
  const power = await saveBill(ctx, null, { name: "Electricity", category: "Utilities", amount: "620", dueDay: "15" });
  const net = await saveBill(ctx, null, { name: "Internet", category: "Internet & phone", amount: "150", dueDay: "5" });

  const students = [
    { name: "Yara Haddad", price: "120", parentName: "Rami Haddad", phone: "054-222-3344", lessons: 6, pays: ["480", "240"] },
    { name: "Noam Levi", price: "150", parentName: "Dina Levi", lessons: 5, pays: ["750"] },
    { name: "Omar Saleh", price: "120", lessons: 7, pays: ["360"] },
    { name: "Tamar Cohen", price: "100", parentName: "Avi Cohen", lessons: 4, pays: ["500"] },
    { name: "Karim Aboud", price: "130", lessons: 3, pays: [] },
  ];
  for (const [i, s] of students.entries()) {
    const id = await saveStudent(ctx, null, { name: s.name, lessonPrice: s.price, parentName: s.parentName ?? "", phone: s.phone ?? "" });
    for (let n = 0; n < s.lessons; n++) {
      await addLessons(ctx, {
        studentId: id,
        lessonDate: addDays(today, -(n * 4 + i)),
        lessonCount: "1",
        price: s.price,
        workerId: i % 2 === 0 ? sara : adam,
      });
    }
    for (const [k, amount] of s.pays.entries()) {
      await recordStudentPayment(ctx, { studentId: id, amount, receivedOn: addDays(today, -(k * 6 + i + 1)), paymentMethod: k % 2 ? "bank_transfer" : "cash", idempotencyKey: randomUUID() });
    }
  }

  // Last month: everything paid. This month: rent and the secretary paid, teachers and other bills still open.
  for (const [workerId, amount] of [[sara, "6500"], [adam, "5200"], [lina, "3800"]] as const) {
    await recordPayout(ctx, { workerId, payMonth: lastMonth, amount, paidOn: addDays(lastMonthStart, 9), paymentMethod: "bank_transfer", idempotencyKey: randomUUID() });
  }
  for (const [billId, amount] of [[rent, "4500"], [power, "620"], [net, "150"]] as const) {
    await recordPayout(ctx, { billId, payMonth: lastMonth, amount, paidOn: addDays(lastMonthStart, 2), paymentMethod: "bank_transfer", idempotencyKey: randomUUID() });
  }
  await recordPayout(ctx, { billId: rent, payMonth: thisMonth, amount: "4500", paidOn: today.slice(0, 8) + "01", paymentMethod: "bank_transfer", idempotencyKey: randomUUID() });
  await recordPayout(ctx, { workerId: lina, payMonth: thisMonth, amount: "3800", paidOn: today.slice(0, 8) + "01", paymentMethod: "cash", idempotencyKey: randomUUID() });

  await addOwnerMoney(ctx, { direction: "in", amount: "20000", happenedOn: addDays(lastMonthStart, 0), note: "Starting money from my savings" });
  await addOwnerMoney(ctx, { direction: "in", amount: "3000", happenedOn: today.slice(0, 8) + "01", note: "Covered the rent — students paid late" });
  await addOwnerMoney(ctx, { direction: "out", amount: "1500", happenedOn: addDays(today, -2), note: "Took for myself" });

  console.log("Money-flow demo data added (students, workers, rent & bills, owner money).");
}
