import { z } from "zod";
import { db, withSystem, type Tx } from "./db";
import { hashPassword, verifyPassword, getDummyHash, newToken, sha256 } from "./password";
import { AppError } from "@/lib/errors";
import { parseInput, requiredText } from "@/lib/validation";
import { isValidCurrency } from "@/lib/money";
import { isValidTimezone } from "@/lib/time";

export const SESSION_DAYS = 30;

export type SessionUser = { id: string; name: string; email: string };

const emailField = z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" }));
const passwordField = z
  .string()
  .min(10, { error: "Use at least 10 characters" })
  .max(200, { error: "Password is too long" })
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), { error: "Use at least one letter and one number" });

const signUpSchema = z.object({
  name: requiredText(120, "Your name"),
  email: emailField,
  password: passwordField,
  businessName: requiredText(120, "Business name"),
  currency: z.string().trim().toUpperCase().refine(isValidCurrency, { error: "Choose a valid currency" }),
  timezone: z.string().trim().refine(isValidTimezone, { error: "Choose a valid timezone" }),
});

/** Fixed-window rate limit stored in the database so it works across server instances. */
export async function hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const [row] = await db()<{ count: number }[]>`
    insert into rate_limits (key, count, reset_at) values (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
    on conflict (key) do update set
      count = case when rate_limits.reset_at < now() then 1 else rate_limits.count + 1 end,
      reset_at = case when rate_limits.reset_at < now() then now() + make_interval(secs => ${windowSeconds}) else rate_limits.reset_at end
    returning count`;
  if (row.count > limit) {
    throw new AppError("rate_limited", "Too many attempts. Please wait a few minutes and try again.");
  }
}

export async function signUp(input: unknown, clientKey = "local"): Promise<{ userId: string; businessId: string }> {
  await hitRateLimit(`signup:${clientKey}`, 10, 3600);
  const data = parseInput(signUpSchema, input);
  const passwordHash = await hashPassword(data.password);
  return withSystem(async (tx) => {
    const existing = await tx`select 1 from users where email = ${data.email}`;
    if (existing.length) {
      throw new AppError("conflict", "An account with this email already exists. Sign in instead.", {
        email: "This email is already registered",
      });
    }
    const [user] = await tx<{ id: string }[]>`
      insert into users (email, name, password_hash) values (${data.email}, ${data.name}, ${passwordHash}) returning id`;
    const businessId = await createBusinessFor(tx, user.id, {
      name: data.businessName,
      currency: data.currency,
      timezone: data.timezone,
    });
    return { userId: user.id, businessId };
  });
}

export async function createBusinessFor(
  tx: Tx,
  userId: string,
  b: { name: string; currency: string; timezone: string },
): Promise<string> {
  const [business] = await tx<{ id: string }[]>`
    insert into businesses (name, default_currency, timezone, created_by)
    values (${b.name}, ${b.currency}, ${b.timezone}, ${userId}) returning id`;
  await tx`insert into memberships (business_id, user_id, role, can_view_finances) values (${business.id}, ${userId}, 'owner', true)`;
  await tx`
    insert into activity_events (business_id, actor_id, event_type, entity_type, entity_id, summary)
    values (${business.id}, ${userId}, 'business.created', 'business', ${business.id}, ${`Created ${b.name}`})`;
  return business.id;
}

const createBusinessSchema = z.object({
  name: requiredText(120, "Business name"),
  currency: z.string().trim().toUpperCase().refine(isValidCurrency, { error: "Choose a valid currency" }),
  timezone: z.string().trim().refine(isValidTimezone, { error: "Choose a valid timezone" }),
});

export async function createAdditionalBusiness(userId: string, input: unknown): Promise<string> {
  const data = parseInput(createBusinessSchema, input);
  return withSystem((tx) => createBusinessFor(tx, userId, data));
}

export async function signIn(emailInput: string, password: string, clientKey = "local"): Promise<SessionUser> {
  const email = String(emailInput ?? "").trim().toLowerCase();
  await hitRateLimit(`login:ip:${clientKey}`, 30, 900);
  await hitRateLimit(`login:email:${sha256(email)}`, 8, 900);
  const [user] = await db()<{ id: string; name: string; email: string; passwordHash: string }[]>`
    select id, name, email, password_hash from users where email = ${email}`;
  if (!user) {
    await verifyPassword(String(password ?? ""), await getDummyHash());
    throw new AppError("unauthenticated", "Email or password is incorrect.");
  }
  const ok = await verifyPassword(String(password ?? ""), user.passwordHash);
  if (!ok) throw new AppError("unauthenticated", "Email or password is incorrect.");
  return { id: user.id, name: user.name, email: user.email };
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db()`insert into sessions (id, user_id, expires_at) values (${sha256(token)}, ${userId}, ${expiresAt})`;
  // Opportunistic cleanup of expired sessions.
  await db()`delete from sessions where user_id = ${userId} and expires_at < now()`;
  return { token, expiresAt };
}

export async function getSessionUser(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db()<SessionUser[]>`
    select u.id, u.name, u.email from sessions s join users u on u.id = s.user_id
    where s.id = ${sha256(token)} and s.expires_at > now()`;
  return row ?? null;
}

export async function deleteSession(token: string | undefined | null) {
  if (!token) return;
  await db()`delete from sessions where id = ${sha256(token)}`;
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  await hitRateLimit(`pwchange:${userId}`, 10, 900);
  const pw = parseInput(passwordField, newPassword);
  const [user] = await db()<{ passwordHash: string }[]>`select password_hash from users where id = ${userId}`;
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new AppError("validation", "Your current password is incorrect.", { currentPassword: "Incorrect password" });
  }
  const hash = await hashPassword(pw);
  await db()`update users set password_hash = ${hash} where id = ${userId}`;
}

export async function createUserForInvite(input: { name: string; email: string; password: string }) {
  const data = parseInput(z.object({ name: requiredText(120, "Your name"), email: emailField, password: passwordField }), input);
  const passwordHash = await hashPassword(data.password);
  const existing = await db()`select 1 from users where email = ${data.email}`;
  if (existing.length) {
    throw new AppError("conflict", "An account with this email already exists. Sign in to accept the invitation.");
  }
  const [user] = await db()<{ id: string }[]>`
    insert into users (email, name, password_hash) values (${data.email}, ${data.name}, ${passwordHash}) returning id`;
  return user.id;
}
