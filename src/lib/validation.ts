import { z } from "zod";
import { AppError } from "./errors";
import { isValidDate, isValidTime } from "./time";

/** Empty strings from forms become null so optional fields are stored as NULL, not "". */
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const optionalText = (max: number, label = "This field") =>
  z.preprocess(
    emptyToNull,
    z.string().trim().max(max, { error: `${label} must be at most ${max} characters` }).nullable().optional(),
  ).transform((v) => v ?? null);

export const requiredText = (max: number, label: string) =>
  z.string({ error: `${label} is required` }).trim().min(1, { error: `${label} is required` }).max(max, {
    error: `${label} must be at most ${max} characters`,
  });

export const optionalEmail = z
  .preprocess(
    emptyToNull,
    z.string().trim().toLowerCase().max(254).pipe(z.email({ error: "Enter a valid email address, like name@example.com" })).nullable().optional(),
  )
  .transform((v) => v ?? null);

export const PHONE_RE = /^\+?[\d\s\-().]{6,30}$/;
export const optionalPhone = z
  .preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(40)
      .refine((v) => PHONE_RE.test(v) && v.replace(/\D/g, "").length >= 6, {
        error: "Enter a valid phone number (digits, spaces, + - ( ) allowed)",
      })
      .nullable()
      .optional(),
  )
  .transform((v) => v ?? null);

export const dateString = (label = "Date") =>
  z.string({ error: `${label} is required` }).trim().refine(isValidDate, { error: `${label} must be a valid date` });

export const optionalDate = (label = "Date") =>
  z.preprocess(emptyToNull, z.string().trim().refine(isValidDate, { error: `${label} must be a valid date` }).nullable().optional())
    .transform((v) => v ?? null);

export const timeString = (label = "Time") =>
  z.string({ error: `${label} is required` }).trim().refine(isValidTime, { error: `${label} must be a valid time (HH:MM)` });

export const optionalUuid = z.preprocess(emptyToNull, z.uuid({ error: "Invalid selection" }).nullable().optional()).transform((v) => v ?? null);
export const uuid = z.uuid({ error: "Invalid id" });

export const tagsField = z
  .preprocess((v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === "string") return v.split(",");
    return [];
  }, z.array(z.string()))
  .transform((tags) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tags) {
      const t = raw.trim().toLowerCase().slice(0, 40);
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    return out.slice(0, 20);
  });

export function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  const first = Object.values(fieldErrors)[0];
  throw new AppError("validation", first ?? "Please check the form.", fieldErrors);
}

/** FormData -> plain object. Keys ending in [] collect all values into arrays. */
export function formDataToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of fd.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (key.endsWith("[]")) {
      const k = key.slice(0, -2);
      (out[k] = (out[k] as unknown[]) ?? []).push(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}
