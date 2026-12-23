import { z } from "zod";
import { PAGE_SIZE } from "@/lib/constants";

/** A 24-hex-character MongoDB ObjectId, as a string. */
export const objectIdString = z.string().regex(/^[0-9a-f]{24}$/i, "That id isn't valid.");

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Use 254 characters or fewer.")
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address, like name@company.com.");

export const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD.")
  .refine((v) => !Number.isNaN(Date.parse(v)), "That date isn't valid.");

/** Optional text from a form: "" becomes null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const requiredText = (max: number, label = "This field") => z.string().trim().min(1, `${label} is required.`).max(max, `Use ${max} characters or fewer.`);

export const phone = z
  .string()
  .trim()
  .max(40)
  .refine((v) => v === "" || (/^\+?[\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15), "Enter a valid phone number with country code.")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

/** Checkbox values from forms ("on", "true") and JSON booleans. */
export const booleanish = z.preprocess((v) => v === true || v === "true" || v === "on" || v === "1", z.boolean());

export const money = z.coerce.number().min(0, "Must be 0 or more.").max(10_000_000, "That amount is too large.").transform((v) => Math.round(v * 100) / 100);
export const count = (max = 10_000_000) => z.coerce.number().int("Use a whole number.").min(0, "Must be 0 or more.").max(max, "That number is too large.");

/** Escapes user text for use inside a MongoDB $regex (search boxes). */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Search box text: trimmed, at most 100 characters, "" → undefined. */
export const searchText = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((v) => (v ? v : undefined));

export const pageParam = z.coerce.number().int().min(1).max(10_000).catch(1).default(1);
export const pageSizeParam = z.coerce.number().int().min(1).max(100).catch(PAGE_SIZE).default(PAGE_SIZE);
export const sortDir = z.enum(["asc", "desc"]).catch("desc").default("desc");

/** An enum query parameter: anything unknown is ignored rather than rejected. */
export const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).optional().catch(undefined);

/** Optional date query parameter. Invalid values are ignored. */
export const optionalYmd = ymd.optional().catch(undefined);

export type FieldErrors = Record<string, string>;

export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Reads URLSearchParams (or Next.js searchParams) into a plain object of first values. */
export function queryObject(params: URLSearchParams | Record<string, string | string[] | undefined>): Record<string, string> {
  if (params instanceof URLSearchParams) return Object.fromEntries(params.entries());
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    const one = Array.isArray(v) ? v[0] : v;
    if (typeof one === "string") out[k] = one;
  }
  return out;
}
