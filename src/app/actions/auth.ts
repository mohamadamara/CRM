"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  signIn,
  signUp,
  createSession,
  deleteSession,
  createUserForInvite,
  createAdditionalBusiness,
  changePassword,
} from "@/server/auth";
import { acceptInvitation, getInvitation } from "@/server/team";
import { listMyBusinesses } from "@/server/business";
import {
  clearSessionCookie,
  clientKey,
  getCurrentUser,
  setBusinessCookie,
  setSessionCookie,
  SESSION_COOKIE,
} from "@/server/session";
import { cookies } from "next/headers";
import { toActionError, type ActionResult } from "@/lib/errors";
import { formDataToObject } from "@/lib/validation";

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/flow";
}

export async function signInAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const user = await signIn(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""), await clientKey());
    const { token, expiresAt } = await createSession(user.id);
    await setSessionCookie(token, expiresAt);
  } catch (err) {
    return toActionError(err);
  }
  redirect(safeNext(fd.get("next")));
}

export async function signUpAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const { userId, businessId } = await signUp(formDataToObject(fd), await clientKey());
    const { token, expiresAt } = await createSession(userId);
    await setSessionCookie(token, expiresAt);
    await setBusinessCookie(businessId);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/flow");
}

export async function signOutAction(fd?: FormData) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await deleteSession(token);
  await clearSessionCookie();
  const next = fd?.get("next");
  redirect(typeof next === "string" && next.startsWith("/invite/") ? next : "/login");
}

export async function switchBusinessAction(businessId: string) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const mine = await listMyBusinesses(user.id);
  // Only switch to a business the user actually belongs to.
  if (mine.some((b) => b.id === businessId)) await setBusinessCookie(businessId);
  revalidatePath("/", "layout");
  redirect("/flow");
}

export async function createBusinessAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  try {
    const businessId = await createAdditionalBusiness(user.id, formDataToObject(fd));
    await setBusinessCookie(businessId);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/", "layout");
  redirect("/flow");
}

export async function acceptInviteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please sign in first." };
  try {
    const businessId = await acceptInvitation(String(fd.get("token") ?? ""), user);
    await setBusinessCookie(businessId);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/", "layout");
  redirect("/flow");
}

export async function registerFromInviteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const token = String(fd.get("token") ?? "");
  try {
    const invite = await getInvitation(token);
    if (!invite || invite.state !== "pending") return { ok: false, error: "This invitation is no longer valid." };
    const name = String(fd.get("name") ?? "");
    const userId = await createUserForInvite({ name, email: invite.email, password: String(fd.get("password") ?? "") });
    const businessId = await acceptInvitation(token, { id: userId, email: invite.email, name });
    const { token: sessionToken, expiresAt } = await createSession(userId);
    await setSessionCookie(sessionToken, expiresAt);
    await setBusinessCookie(businessId);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/flow");
}

export async function changePasswordAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  try {
    if (fd.get("newPassword") !== fd.get("confirmPassword")) {
      return { ok: false, error: "The new passwords don't match.", fieldErrors: { confirmPassword: "Doesn't match" } };
    }
    await changePassword(user.id, String(fd.get("currentPassword") ?? ""), String(fd.get("newPassword") ?? ""));
    return { ok: true, message: "Password changed" };
  } catch (err) {
    return toActionError(err);
  }
}
