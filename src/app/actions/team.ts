"use server";

import { runAction } from "@/server/action";
import { appUrl } from "@/server/session";
import { inviteMember, revokeInvitation, updateMember, setMemberStatus } from "@/server/team";
import { formDataToObject } from "@/lib/validation";
import type { ActionResult } from "@/lib/errors";

export type InviteActionData = { inviteUrl: string; email: string; emailSent: boolean; emailProblem: "not_configured" | "failed" | null };

export async function inviteAction(_prev: ActionResult<InviteActionData> | null, fd: FormData) {
  return runAction<InviteActionData>(async (ctx) => {
    const res = await inviteMember(ctx, formDataToObject(fd), appUrl());
    return {
      data: {
        inviteUrl: res.inviteUrl,
        email: String(fd.get("email") ?? "").trim().toLowerCase(),
        emailSent: res.email.sent,
        emailProblem: res.email.sent ? null : res.email.reason,
      },
      message: res.email.sent ? "Invitation email sent" : "Invitation created — share the link",
    };
  });
}

export async function revokeInviteAction(id: string) {
  return runAction(async (ctx) => {
    await revokeInvitation(ctx, id);
    return { message: "Invitation cancelled" };
  });
}

export async function updateMemberAction(_prev: ActionResult | null, fd: FormData) {
  return runAction(async (ctx) => {
    await updateMember(ctx, String(fd.get("membershipId") ?? ""), formDataToObject(fd));
    return { message: "Team member updated" };
  });
}

export async function setMemberStatusAction(id: string, status: "active" | "inactive") {
  return runAction(async (ctx) => {
    await setMemberStatus(ctx, id, status);
    return { message: status === "inactive" ? "Access removed" : "Access restored" };
  });
}
