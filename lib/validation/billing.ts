import { z } from "zod";
import { BILLING_INTERVALS, CURRENCIES, INVOICE_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, PLAN_FEATURE_KEYS, SUBSCRIPTION_STATUSES } from "@/lib/constants";
import { booleanish, count, money, objectIdString, optionalEnum, optionalText, optionalYmd, pageParam, requiredText, searchText, ymd } from "@/lib/validation/common";

// --- Plans ---------------------------------------------------------------------------------

const planFields = {
  name: requiredText(80, "Plan name"),
  description: optionalText(500).transform((v) => v ?? ""),
  currency: z.enum(CURRENCIES),
  monthlyPrice: money,
  yearlyPrice: money,
  includedCallMinutes: count(),
  whatsappMessageLimit: count(),
  phoneNumberLimit: count(1000).refine((v) => v >= 1, "At least 1."),
  teamMemberLimit: count(10_000).refine((v) => v >= 1, "At least 1."),
  features: z.array(z.enum(PLAN_FEATURE_KEYS)).max(PLAN_FEATURE_KEYS.length).default([]),
  hardLimit: booleanish.default(false),
  overageCallMinuteRate: money.default(0),
  overageMessageRate: money.default(0),
  trialDays: count(90).default(14),
  isActive: booleanish.default(true),
  isPublic: booleanish.default(true),
  sortOrder: count(1000).default(0),
};

export const createPlanSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, "Use 2–40 lowercase letters, numbers, dashes or underscores."),
  ...planFields,
});
export type CreatePlanInput = z.output<typeof createPlanSchema>;

/** The plan code is permanent: subscriptions and Phase 1 refer to it. */
export const updatePlanSchema = z.strictObject(planFields).partial();
export type UpdatePlanInput = z.output<typeof updatePlanSchema>;

// --- Subscriptions -----------------------------------------------------------------------

export const subscriptionActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("extend_trial"), days: count(90).refine((v) => v >= 1, "At least 1 day."), reason: optionalText(500) }),
  z.strictObject({ action: z.literal("end_trial"), reason: optionalText(500) }),
  z.strictObject({ action: z.literal("renew"), reason: optionalText(500) }),
  z.strictObject({ action: z.literal("cancel_at_period_end"), value: z.boolean(), reason: optionalText(500) }),
  z.strictObject({ action: z.literal("set_status"), status: z.enum(SUBSCRIPTION_STATUSES), reason: optionalText(500) }),
]);
export type SubscriptionAction = z.output<typeof subscriptionActionSchema>;

export const listSubscriptionsQuery = z.object({
  q: searchText,
  status: optionalEnum(SUBSCRIPTION_STATUSES),
  plan: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional().catch(undefined),
  interval: optionalEnum(BILLING_INTERVALS),
  renewal: optionalEnum(["7d", "30d", "overdue"] as const),
  page: pageParam,
});
export type ListSubscriptionsQuery = z.output<typeof listSubscriptionsQuery>;

// --- Invoices and payments ---------------------------------------------------------------

export const createInvoiceSchema = z
  .strictObject({
    organizationId: objectIdString,
    description: requiredText(200, "Description"),
    amount: money.refine((v) => v > 0, "Enter an amount greater than 0."),
    currency: z.enum(CURRENCIES),
    periodStart: ymd,
    periodEnd: ymd,
    dueDate: z
      .union([ymd, z.literal("")])
      .optional()
      .transform((v) => (v ? v : null)),
    status: z.enum(["draft", "open"]).default("open"),
    notes: optionalText(1000),
  })
  .refine((v) => v.periodStart <= v.periodEnd, { path: ["periodEnd"], message: "The period must end on or after its start." });
export type CreateInvoiceInput = z.output<typeof createInvoiceSchema>;

export const invoiceActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("finalize") }),
  z.strictObject({ action: z.literal("void"), reason: optionalText(500) }),
  z.strictObject({ action: z.literal("mark_uncollectible"), reason: optionalText(500) }),
]);

export const recordPaymentSchema = z.strictObject({
  amount: money.refine((v) => v > 0, "Enter an amount greater than 0."),
  method: z.enum(PAYMENT_METHODS),
  reference: optionalText(120),
  paidOn: ymd,
  status: z.enum(["succeeded", "pending", "failed"]).default("succeeded"),
  notes: optionalText(1000),
});
export type RecordPaymentInput = z.output<typeof recordPaymentSchema>;

export const listInvoicesQuery = z.object({
  q: searchText,
  status: optionalEnum(INVOICE_STATUSES),
  org: objectIdString.optional().catch(undefined),
  from: optionalYmd,
  to: optionalYmd,
  overdue: optionalEnum(["1"] as const),
  page: pageParam,
});
export type ListInvoicesQuery = z.output<typeof listInvoicesQuery>;

export const listPaymentsQuery = z.object({
  status: optionalEnum(PAYMENT_STATUSES),
  org: objectIdString.optional().catch(undefined),
  from: optionalYmd,
  to: optionalYmd,
  page: pageParam,
});
export type ListPaymentsQuery = z.output<typeof listPaymentsQuery>;
