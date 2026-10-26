import "server-only";
import { revalidatePath } from "next/cache";
import { getOptionalCtx } from "./session";
import { toActionError, type ActionResult } from "@/lib/errors";
import type { Ctx } from "./types";

/**
 * Wraps a server action: re-reads the session and membership (never trusts the client), converts errors into
 * safe messages, and refreshes server-rendered data after a successful change.
 */
export async function runAction<T>(
  fn: (ctx: Ctx) => Promise<{ data?: T; message?: string } | void>,
  opts: { revalidate?: boolean } = {},
): Promise<ActionResult<T>> {
  const ctx = await getOptionalCtx();
  if (!ctx) return { ok: false, error: "Your session has ended. Please sign in again." };
  try {
    const result = (await fn(ctx)) ?? {};
    if (opts.revalidate !== false) revalidatePath("/", "layout");
    return { ok: true, data: result.data, message: result.message };
  } catch (err) {
    return toActionError(err);
  }
}

/** Same as runAction but for actions that return data directly (pickers, search). Errors become null. */
export async function runQuery<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T | null> {
  const ctx = await getOptionalCtx();
  if (!ctx) return null;
  try {
    return await fn(ctx);
  } catch (err) {
    toActionError(err);
    return null;
  }
}
