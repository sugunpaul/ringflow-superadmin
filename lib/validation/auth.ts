import { z } from "zod";
import { email } from "@/lib/validation/common";

export const password = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "Use 128 characters or fewer.")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Include at least one letter and one number.");

const token = z.string().min(20, "This link isn't valid.").max(200, "This link isn't valid.");

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1, "Enter your password.").max(128, "Use 128 characters or fewer."),
});

export const emailOnlySchema = z.strictObject({ email });

export const resetPasswordSchema = z
  .strictObject({ token, password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "The passwords don't match." });

export const verifyEmailSchema = z.strictObject({ token });

export const changePasswordSchema = z
  .strictObject({ currentPassword: z.string().min(1, "Enter your current password.").max(128), password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "The passwords don't match." });

/** Only same-site relative paths under /super-admin are accepted as post-login destinations. */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/super-admin") || value.startsWith("//") || value.includes("\\") || value.length > 300) return null;
  if (value.startsWith("/super-admin/login")) return null;
  return value;
}
