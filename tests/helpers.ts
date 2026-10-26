import { randomUUID } from "node:crypto";
import { signUp, createUserForInvite } from "@/server/auth";
import { loadCtx } from "@/server/business";
import { inviteMember, acceptInvitation, updateMember, listMembers } from "@/server/team";
import { db } from "@/server/db";
import type { Ctx } from "@/server/types";
import type { Role } from "@/lib/permissions";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function makeOwner(opts: { business?: string; currency?: string; timezone?: string } = {}): Promise<Ctx> {
  const email = `owner-${unique()}@example.com`;
  const { userId, businessId } = await signUp(
    {
      name: "Olivia Owner",
      email,
      password: "correct-horse-42",
      businessName: opts.business ?? "Acme Cleaning",
      currency: opts.currency ?? "USD",
      timezone: opts.timezone ?? "UTC",
    },
    `test-${unique()}`,
  );
  // Tests should not depend on business hours unless they say so.
  await db()`update businesses set operating_hours = ${db().json({
    0: { open: "00:00", close: "23:59" },
    1: { open: "00:00", close: "23:59" },
    2: { open: "00:00", close: "23:59" },
    3: { open: "00:00", close: "23:59" },
    4: { open: "00:00", close: "23:59" },
    5: { open: "00:00", close: "23:59" },
    6: { open: "00:00", close: "23:59" },
  })} where id = ${businessId}`;
  return (await loadCtx({ id: userId, name: "Olivia Owner", email }, businessId))!;
}

export async function addMember(owner: Ctx, role: Exclude<Role, "owner">, opts: { finances?: boolean; name?: string } = {}): Promise<Ctx> {
  const email = `${role}-${unique()}@example.com`;
  const name = opts.name ?? (role === "manager" ? "Mona Manager" : "Eli Employee");
  const res = await inviteMember(owner, { email, role, canViewFinances: opts.finances ? "on" : "" }, "http://localhost:3000");
  const token = res.inviteUrl.split("/invite/")[1];
  const userId = await createUserForInvite({ name, email, password: "correct-horse-42" });
  await acceptInvitation(token, { id: userId, email, name });
  return (await loadCtx({ id: userId, name, email }, owner.businessId))!;
}

export async function reloadCtx(ctx: Ctx): Promise<Ctx> {
  return (await loadCtx({ id: ctx.userId, name: ctx.userName, email: ctx.userEmail }, ctx.businessId))!;
}

export async function membershipIdOf(owner: Ctx, userId: string) {
  const members = await listMembers(owner, { includeInactive: true });
  return members.find((m) => m.userId === userId)!.id;
}

export { updateMember };

export const key = () => randomUUID();
