import { z } from "zod";
import { db, withSystem, withTenant, type Tx } from "./db";
import type { Ctx } from "./types";
import { logActivity } from "./activity";
import { sendEmail, type EmailResult } from "./email";
import { newToken, sha256 } from "./password";
import { can, ROLE_LABELS, type Role } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { optionalPhone, optionalText, parseInput, uuid } from "@/lib/validation";
import { todayIn } from "@/lib/time";

export type MemberRow = {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  status: "active" | "inactive";
  canViewFinances: boolean;
  jobTitle: string | null;
  phone: string | null;
  createdAt: Date;
  openTasks: number;
  overdueTasks: number;
  completedLast30: number;
};

export async function listMembers(ctx: Ctx, opts: { includeInactive?: boolean } = {}): Promise<MemberRow[]> {
  const today = todayIn(ctx.business.timezone);
  const staff = can(ctx, "team.manage") || ctx.role === "manager";
  return withTenant(ctx, (tx) => tx<MemberRow[]>`
    select m.id, m.user_id, p.name, ${staff ? tx`p.email` : tx`null::text`} as email, m.role, m.status,
           m.can_view_finances, m.job_title, ${staff ? tx`m.phone` : tx`null::text`} as phone, m.created_at,
           coalesce(t.open_tasks, 0)::int as open_tasks, coalesce(t.overdue_tasks, 0)::int as overdue_tasks,
           coalesce(t.completed_last_30, 0)::int as completed_last_30
    from memberships m
    join people p on p.id = m.user_id
    left join lateral (
      select count(*) filter (where status <> 'completed') as open_tasks,
             count(*) filter (where status <> 'completed' and due_date < ${today}) as overdue_tasks,
             count(*) filter (where status = 'completed' and completed_at > now() - interval '30 days') as completed_last_30
      from tasks where business_id = m.business_id and assignee_id = m.user_id and archived_at is null
    ) t on true
    where m.business_id = ${ctx.businessId}
      ${opts.includeInactive ? tx`` : tx`and m.status = 'active'`}
    order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end, p.name`);
}

/** Small list for "assign to" pickers. */
export async function listAssignableMembers(ctx: Ctx): Promise<{ userId: string; name: string; role: Role }[]> {
  return withTenant(ctx, (tx) => tx<{ userId: string; name: string; role: Role }[]>`
    select m.user_id, p.name, m.role from memberships m join people p on p.id = m.user_id
    where m.business_id = ${ctx.businessId} and m.status = 'active' order by p.name`);
}

export type InvitationRow = {
  id: string;
  email: string;
  role: Role;
  canViewFinances: boolean;
  createdAt: Date;
  expiresAt: Date;
  invitedByName: string | null;
};

export async function listPendingInvitations(ctx: Ctx): Promise<InvitationRow[]> {
  if (!can(ctx, "team.manage")) return [];
  return withTenant(ctx, (tx) => tx<InvitationRow[]>`
    select i.id, i.email, i.role, i.can_view_finances, i.created_at, i.expires_at, p.name as invited_by_name
    from invitations i left join people p on p.id = i.invited_by
    where i.business_id = ${ctx.businessId} and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    order by i.created_at desc`);
}

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" })),
  role: z.enum(["manager", "employee"], { error: "Choose a role" }),
  canViewFinances: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  jobTitle: optionalText(80, "Job title"),
});

export type InviteResult = { invitationId: string; inviteUrl: string; email: EmailResult };

export async function inviteMember(ctx: Ctx, input: unknown, appUrl: string): Promise<InviteResult> {
  if (!can(ctx, "team.manage")) throw forbidden("Only the owner can invite team members.");
  const data = parseInput(inviteSchema, input);
  const token = newToken();
  const invitationId = await withTenant(ctx, async (tx) => {
    const [existingMember] = await tx`
      select 1 from memberships m join people p on p.id = m.user_id
      where m.business_id = ${ctx.businessId} and p.email = ${data.email} and m.status = 'active'`;
    if (existingMember) throw invalid("This person is already on your team.", { email: "Already a team member" });
    // Replace any earlier pending invitation for the same email.
    await tx`
      update invitations set revoked_at = now()
      where business_id = ${ctx.businessId} and email = ${data.email} and accepted_at is null and revoked_at is null`;
    const [inv] = await tx<{ id: string }[]>`
      insert into invitations (business_id, email, role, can_view_finances, job_title, token_hash, invited_by, expires_at)
      values (${ctx.businessId}, ${data.email}, ${data.role}, ${data.role === "manager" && data.canViewFinances},
              ${data.jobTitle}, ${sha256(token)}, ${ctx.userId}, now() + interval '7 days')
      returning id`;
    await logActivity(tx, ctx, {
      type: "member.invited",
      entityType: "member",
      entityId: inv.id,
      summary: `Invited ${data.email} as ${ROLE_LABELS[data.role].toLowerCase()}`,
      metadata: { role: data.role },
    });
    return inv.id;
  });
  const inviteUrl = `${appUrl.replace(/\/$/, "")}/invite/${token}`;
  const email = await sendEmail({
    to: data.email,
    subject: `${ctx.userName} invited you to ${ctx.business.name} on Business OS`,
    text: `${ctx.userName} invited you to join ${ctx.business.name} as ${ROLE_LABELS[data.role].toLowerCase()}.\n\nAccept the invitation: ${inviteUrl}\n\nThis link expires in 7 days.`,
  });
  return { invitationId, inviteUrl, email };
}

export async function revokeInvitation(ctx: Ctx, invitationId: string) {
  if (!can(ctx, "team.manage")) throw forbidden();
  const id = parseInput(uuid, invitationId);
  await withTenant(ctx, async (tx) => {
    const res = await tx`update invitations set revoked_at = now() where id = ${id} and business_id = ${ctx.businessId} and accepted_at is null and revoked_at is null`;
    if (res.count === 0) throw notFound("Invitation");
  });
}

const memberUpdateSchema = z.object({
  role: z.enum(["owner", "manager", "employee"]),
  canViewFinances: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  jobTitle: optionalText(80, "Job title"),
  phone: optionalPhone,
});

export async function updateMember(ctx: Ctx, membershipId: string, input: unknown) {
  if (!can(ctx, "team.manage")) throw forbidden();
  const id = parseInput(uuid, membershipId);
  const data = parseInput(memberUpdateSchema, input);
  await withTenant(ctx, async (tx) => {
    const [m] = await tx<{ userId: string; role: Role; name: string }[]>`
      select m.user_id, m.role, p.name from memberships m join people p on p.id = m.user_id
      where m.id = ${id} and m.business_id = ${ctx.businessId} for update of m`;
    if (!m) throw notFound("Team member");
    if (m.role === "owner" && data.role !== "owner") await assertAnotherOwner(tx, ctx.businessId, m.userId);
    await tx`
      update memberships set role = ${data.role}, can_view_finances = ${data.role === "owner" || (data.role === "manager" && data.canViewFinances)},
        job_title = ${data.jobTitle}, phone = ${data.phone}
      where id = ${id}`;
    await logActivity(tx, ctx, {
      type: "member.updated",
      entityType: "member",
      entityId: id,
      summary: `Updated ${m.name}: ${ROLE_LABELS[data.role].toLowerCase()}`,
      metadata: { role: data.role, finances: data.canViewFinances },
    });
  });
}

async function assertAnotherOwner(tx: Tx, businessId: string, exceptUserId: string) {
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from memberships
    where business_id = ${businessId} and role = 'owner' and status = 'active' and user_id <> ${exceptUserId}`;
  if (n === 0) throw new AppError("invalid_state", "A business needs at least one active owner.");
}

export async function setMemberStatus(ctx: Ctx, membershipId: string, status: "active" | "inactive") {
  if (!can(ctx, "team.manage")) throw forbidden();
  const id = parseInput(uuid, membershipId);
  await withTenant(ctx, async (tx) => {
    const [m] = await tx<{ userId: string; role: Role; name: string }[]>`
      select m.user_id, m.role, p.name from memberships m join people p on p.id = m.user_id
      where m.id = ${id} and m.business_id = ${ctx.businessId} for update of m`;
    if (!m) throw notFound("Team member");
    if (status === "inactive") {
      if (m.userId === ctx.userId) throw new AppError("invalid_state", "You can't deactivate your own access.");
      if (m.role === "owner") await assertAnotherOwner(tx, ctx.businessId, m.userId);
    }
    await tx`update memberships set status = ${status} where id = ${id}`;
    await logActivity(tx, ctx, {
      type: status === "inactive" ? "member.deactivated" : "member.reactivated",
      entityType: "member",
      entityId: id,
      summary: status === "inactive" ? `Deactivated access for ${m.name}` : `Restored access for ${m.name}`,
    });
  });
}

// ------------------------------------------------------------------ invitation acceptance (no tenant yet)

export type InvitationPreview = {
  businessName: string;
  email: string;
  role: Role;
  state: "pending" | "expired" | "used" | "revoked";
  invitedBy: string | null;
};

export async function getInvitation(token: string): Promise<InvitationPreview | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db()<(InvitationPreview & { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null })[]>`
    select b.name as business_name, i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at, u.name as invited_by
    from invitations i join businesses b on b.id = i.business_id left join users u on u.id = i.invited_by
    where i.token_hash = ${sha256(token)}`;
  if (!row) return null;
  const state = row.acceptedAt ? "used" : row.revokedAt ? "revoked" : row.expiresAt < new Date() ? "expired" : "pending";
  return { businessName: row.businessName, email: row.email, role: row.role, state, invitedBy: row.invitedBy };
}

/** Accepts an invitation for a signed-in user. The user's email must match the invited email. */
export async function acceptInvitation(token: string, user: { id: string; email: string; name: string }): Promise<string> {
  return withSystem(async (tx) => {
    const [inv] = await tx<
      { id: string; businessId: string; email: string; role: Role; canViewFinances: boolean; jobTitle: string | null; expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null }[]
    >`select id, business_id, email, role, can_view_finances, job_title, expires_at, accepted_at, revoked_at
      from invitations where token_hash = ${sha256(token)} for update`;
    if (!inv || inv.revokedAt) throw new AppError("not_found", "This invitation is no longer valid.");
    if (inv.acceptedAt) throw new AppError("invalid_state", "This invitation has already been used.");
    if (inv.expiresAt < new Date()) throw new AppError("invalid_state", "This invitation has expired. Ask for a new one.");
    if (inv.email !== user.email.toLowerCase()) {
      throw new AppError("forbidden", `This invitation was sent to ${inv.email}. Sign in with that email to accept it.`);
    }
    await tx`
      insert into memberships (business_id, user_id, role, can_view_finances, job_title)
      values (${inv.businessId}, ${user.id}, ${inv.role}, ${inv.canViewFinances}, ${inv.jobTitle})
      on conflict (business_id, user_id) do update set status = 'active', role = excluded.role,
        can_view_finances = excluded.can_view_finances, job_title = coalesce(excluded.job_title, memberships.job_title)`;
    await tx`update invitations set accepted_at = now(), accepted_by = ${user.id} where id = ${inv.id}`;
    await tx`
      insert into activity_events (business_id, actor_id, event_type, entity_type, entity_id, summary)
      values (${inv.businessId}, ${user.id}, 'member.joined', 'member', ${inv.id}, ${`${user.name} joined the team`})`;
    return inv.businessId;
  });
}
