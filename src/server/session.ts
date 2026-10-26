import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "./auth";
import { loadCtx } from "./business";
import type { Ctx } from "./types";
import { can, type Permission } from "@/lib/permissions";

export const SESSION_COOKIE = "bos_session";
export const BUSINESS_COOKIE = "bos_business";

const secure = process.env.NODE_ENV === "production" && !process.env.APP_URL?.startsWith("http://");

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getSessionUser(token);
});

/** The signed-in member's context for the active business, or null. Membership is re-verified on every request. */
export const getOptionalCtx = cache(async (): Promise<Ctx | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const preferred = (await cookies()).get(BUSINESS_COOKIE)?.value ?? null;
  return (await loadCtx(user, preferred)) ?? (preferred ? await loadCtx(user, null) : null);
});

export async function requireCtx(): Promise<Ctx> {
  const ctx = await getOptionalCtx();
  if (ctx) return ctx;
  const user = await getCurrentUser();
  redirect(user ? "/welcome" : "/login");
}

/** Like requireCtx, but sends members without the permission back to the overview (pages render in parallel with layouts). */
export async function requirePermission(permission: Permission): Promise<Ctx> {
  const ctx = await requireCtx();
  if (!can(ctx, permission)) redirect("/overview");
  return ctx;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: expiresAt });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function setBusinessCookie(businessId: string) {
  (await cookies()).set(BUSINESS_COOKIE, businessId, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

/** Best-effort client identifier for rate limiting. */
export async function clientKey(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local").slice(0, 64);
}

export function appUrl(): string {
  return process.env.APP_URL || "http://localhost:3000";
}
