import { z } from "zod";
import { ACCOUNT_STATUSES, BILLING_INTERVALS, ONBOARDING_STEP_KEYS } from "@/lib/constants";
import { booleanish, count, email, objectIdString, optionalEnum, optionalText, optionalYmd, pageParam, phone, requiredText, searchText, sortDir } from "@/lib/validation/common";

const timezone = z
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
  }, "Choose a valid timezone.");

export const createClientSchema = z.strictObject({
  organizationName: requiredText(200, "Organization name"),
  industry: optionalText(80),
  country: optionalText(80),
  timezone: timezone.default("Europe/London"),
  contactName: requiredText(120, "Client Admin name"),
  contactEmail: email,
  contactPhone: phone,
  jobTitle: optionalText(80),
  planId: objectIdString,
  billingInterval: z.enum(BILLING_INTERVALS).default("month"),
  startTrial: booleanish.default(true),
  sendInvite: booleanish.default(true),
});
export type CreateClientInput = z.output<typeof createClientSchema>;

export const updateClientSchema = z
  .strictObject({
    name: requiredText(200, "Organization name").optional(),
    industry: optionalText(80),
    country: optionalText(80),
    contactName: optionalText(120),
    contactEmail: email.nullable().optional().or(z.literal("").transform(() => null)),
    contactPhone: phone,
  })
  .partial();
export type UpdateClientInput = z.output<typeof updateClientSchema>;

export const clientStatusSchema = z.strictObject({
  action: z.enum(["activate", "suspend"]),
  reason: optionalText(500),
});

export const changeSubscriptionSchema = z.strictObject({
  planId: objectIdString,
  billingInterval: z.enum(BILLING_INTERVALS),
  status: z.enum(["trialing", "active"]).default("active"),
  trialDays: count(90).optional(),
  reason: optionalText(500),
});
export type ChangeSubscriptionInput = z.output<typeof changeSubscriptionSchema>;

export const onboardingUpdateSchema = z.strictObject({
  step: z.enum(ONBOARDING_STEP_KEYS),
  completed: z.boolean(),
});

export const CLIENT_SORTS = ["name", "createdAt", "status", "plan", "usage"] as const;

export const listClientsQuery = z.object({
  q: searchText,
  plan: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional().catch(undefined),
  status: optionalEnum(ACCOUNT_STATUSES),
  from: optionalYmd,
  to: optionalYmd,
  sample: optionalEnum(["only", "exclude"] as const),
  sort: z.enum(CLIENT_SORTS).catch("createdAt").default("createdAt"),
  dir: sortDir,
  page: pageParam,
});
export type ListClientsQuery = z.output<typeof listClientsQuery>;
