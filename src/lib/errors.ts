// Errors that are safe to show to users. Anything else is logged and replaced with a generic message.

export type ErrorCode = "validation" | "forbidden" | "not_found" | "conflict" | "rate_limited" | "unauthenticated" | "invalid_state";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors?: Record<string, string>;
  constructor(code: ErrorCode, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export const forbidden = (message = "You don't have permission to do that.") => new AppError("forbidden", message);
export const notFound = (what = "Record") => new AppError("not_found", `${what} not found.`);
export const invalid = (message: string, fieldErrors?: Record<string, string>) => new AppError("validation", message, fieldErrors);

type PgError = { code?: string; message?: string; constraint_name?: string; constraint?: string };

/** Converts database errors into user-facing AppErrors. Returns null for unexpected errors. */
export function fromDatabaseError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  const e = err as PgError;
  switch (e?.code) {
    case "P0001": // raised by our own triggers with a user-facing message
      return new AppError("invalid_state", e.message ?? "This change isn't allowed.");
    case "42501":
      return forbidden(e.message?.startsWith("Employees") ? e.message : undefined);
    case "23P01":
      return new AppError("conflict", "This time overlaps another appointment for the same team member.");
    case "23505":
      return new AppError("conflict", "This record already exists.");
    case "23503":
      return new AppError("validation", "A linked record no longer exists or isn't available.");
    case "23514":
      return new AppError("validation", "Some values are not valid. Please check the form.");
    case "22P02":
      return new AppError("validation", "Some values have an invalid format.");
    default:
      return null;
  }
}

export type ActionResult<T = unknown> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export function toActionError(err: unknown): { ok: false; error: string; fieldErrors?: Record<string, string> } {
  const appError = fromDatabaseError(err);
  if (appError) return { ok: false, error: appError.message, fieldErrors: appError.fieldErrors };
  // Never leak stack traces or SQL details to the user.
  console.error("[unexpected]", err);
  return { ok: false, error: "Something went wrong. Please try again." };
}
