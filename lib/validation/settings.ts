import { z } from "zod";
import { BILLING_INTERVALS, CURRENCIES } from "@/lib/constants";
import { booleanish, count, email, optionalText } from "@/lib/validation/common";

const color = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #1b274a.");
const url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "Use an https:// address.")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null);
const optionalEmail = z
  .union([email, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const between = (min: number, max: number) => count(max).refine((v) => v >= min, `Use ${min} or more.`);

export const platformSettingsSchema = z.strictObject({
  platform: z.strictObject({
    name: z.string().trim().min(1, "Enter the platform name.").max(80),
    supportEmail: optionalEmail,
    supportPhone: optionalText(40),
    website: url,
    timezone: z
      .string()
      .trim()
      .max(64)
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat("en-GB", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "Choose a valid timezone."),
  }),
  branding: z.strictObject({ primaryColor: color, accentColor: color, logoUrl: url, emailFooter: optionalText(300) }),
  defaults: z.strictObject({
    planCode: z
      .string()
      .trim()
      .max(40)
      .regex(/^[a-z0-9_-]*$/)
      .transform((v) => (v === "" ? null : v))
      .nullable(),
    trialDays: between(0, 90),
    currency: z.enum(CURRENCIES),
    billingInterval: z.enum(BILLING_INTERVALS),
    invoiceDueDays: between(0, 120),
  }),
  notifications: z.strictObject({
    emailOnNewLead: booleanish,
    emailOnNewTicket: booleanish,
    emailOnFailedPayment: booleanish,
    alertEmail: optionalEmail,
  }),
  security: z.strictObject({
    sessionHours: between(1, 24),
    idleTimeoutMinutes: between(5, 240),
    maxLoginAttempts: between(3, 50),
    passwordMinLength: between(12, 128),
  }),
  config: z.strictObject({ maintenanceMode: booleanish, allowClientSignups: booleanish }),
});
export type PlatformSettingsInput = z.output<typeof platformSettingsSchema>;
