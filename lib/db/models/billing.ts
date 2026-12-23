import { OID, byOrg, model, Schema, opts, tenant, timestamps, createdOnly, trimmed, nullableString } from "@/lib/db/models/_define";
import { BILLING_INTERVALS, CURRENCIES, INVOICE_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, PLAN_FEATURE_KEYS, SUBSCRIPTION_CHANGE_TYPES, SUBSCRIPTION_STATUSES } from "@/lib/constants";

/** Platform catalogue of plans. Subscriptions copy the plan's terms when assigned, so editing a plan never changes existing contracts. */
const planSchema = new Schema(
  {
    code: { type: String, required: true, match: /^[a-z0-9][a-z0-9_-]{1,39}$/ },
    name: trimmed(80, true),
    description: trimmed(500),
    currency: { type: String, enum: CURRENCIES, required: true },
    monthlyPrice: { type: Number, min: 0, required: true },
    yearlyPrice: { type: Number, min: 0, required: true },
    includedCallMinutes: { type: Number, min: 0, required: true },
    whatsappMessageLimit: { type: Number, min: 0, required: true },
    phoneNumberLimit: { type: Number, min: 1, required: true },
    teamMemberLimit: { type: Number, min: 1, required: true },
    features: { type: [{ type: String, enum: PLAN_FEATURE_KEYS }], default: [] },
    usageLimits: {
      hardLimit: { type: Boolean, default: false },
      overageCallMinuteRate: { type: Number, min: 0, default: 0 },
      overageMessageRate: { type: Number, min: 0, default: 0 },
    },
    trialDays: { type: Number, min: 0, max: 90, default: 14 },
    isActive: { type: Boolean, default: true },
    isPublic: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    isSample: { type: Boolean, default: false },
    createdBy: { type: OID, ref: "User", default: null },
    updatedBy: { type: OID, ref: "User", default: null },
  },
  opts("subscription_plans", timestamps),
);
planSchema.index({ code: 1 }, { name: "code_unique", unique: true });
planSchema.index({ isActive: 1, sortOrder: 1 }, { name: "isActive_sortOrder" });
export const SubscriptionPlan = model("SubscriptionPlan", planSchema);

/**
 * `subscriptions` (shared with Phase 1's billing page: one per organization,
 * unique index on organizationId). `planId` keeps Phase 1's plan code string;
 * `planRef` points at the subscription_plans document.
 */
const subscriptionSchema = new Schema(
  {
    ...tenant,
    planId: { type: String, required: true, maxlength: 40 },
    planRef: { type: OID, ref: "SubscriptionPlan", default: null },
    planName: trimmed(80, true),
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true },
    billingInterval: { type: String, enum: BILLING_INTERVALS, required: true },
    priceAmount: { type: Number, min: 0, default: null },
    currency: { type: String, required: true, maxlength: 3 },
    callMinutesAllowance: { type: Number, min: 0, required: true },
    whatsappMessageAllowance: { type: Number, min: 0, required: true },
    teamMemberLimit: { type: Number, min: 1, required: true },
    phoneNumberLimit: { type: Number, min: 1, default: null },
    features: { type: [String], default: undefined },
    currentPeriodStart: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    currentPeriodEnd: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    trialEndsAt: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    canceledAt: { type: Date, default: null },
    isSample: { type: Boolean, default: false },
  },
  opts("subscriptions", timestamps),
);
subscriptionSchema.index({ organizationId: 1 }, { name: "organizationId_unique", unique: true });
subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 }, { name: "status_currentPeriodEnd" });
subscriptionSchema.index({ planId: 1 }, { name: "planId" });
export const Subscription = model("Subscription", subscriptionSchema);

const termsSnapshot = {
  planId: { type: String, default: null },
  planName: { type: String, default: null },
  status: { type: String, default: null },
  billingInterval: { type: String, default: null },
  priceAmount: { type: Number, default: null },
  currency: { type: String, default: null },
};

/** Append-only history of every subscription change (assignments, upgrades, trials, renewals, cancellations). */
const historySchema = new Schema(
  {
    ...tenant,
    subscriptionId: { type: OID, ref: "Subscription", required: true },
    changeType: { type: String, enum: SUBSCRIPTION_CHANGE_TYPES, required: true },
    from: { type: termsSnapshot, default: null },
    to: { type: termsSnapshot, required: true },
    reason: nullableString(500),
    changedBy: { type: OID, ref: "User", default: null },
    effectiveAt: { type: Date, required: true },
    isSample: { type: Boolean, default: false },
  },
  opts("subscription_history", createdOnly),
);
byOrg(historySchema, ["createdAt", -1]);
historySchema.index({ subscriptionId: 1, createdAt: -1 }, { name: "subscriptionId_createdAt" });
export const SubscriptionHistory = model("SubscriptionHistory", historySchema);

/** `invoices` (shared with Phase 1's billing page). */
const invoiceSchema = new Schema(
  {
    ...tenant,
    invoiceNumber: { type: String, required: true, maxlength: 64 },
    subscriptionId: { type: OID, ref: "Subscription", default: null },
    periodStart: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    periodEnd: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    lineItems: {
      type: [
        {
          _id: false,
          description: trimmed(200, true),
          quantity: { type: Number, min: 0, required: true },
          unitAmount: { type: Number, min: 0, required: true },
        },
      ],
      default: undefined,
    },
    amount: { type: Number, min: 0, required: true },
    currency: { type: String, required: true, maxlength: 3 },
    status: { type: String, enum: INVOICE_STATUSES, required: true },
    issuedAt: { type: Date, required: true },
    dueAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    voidedAt: { type: Date, default: null },
    notes: nullableString(1000),
    isSample: { type: Boolean, default: false },
    createdBy: { type: OID, ref: "User", default: null },
  },
  opts("invoices", timestamps),
);
invoiceSchema.index({ invoiceNumber: 1 }, { name: "invoiceNumber_unique", unique: true });
byOrg(invoiceSchema, ["issuedAt", -1]);
invoiceSchema.index({ status: 1, dueAt: 1 }, { name: "status_dueAt" });
invoiceSchema.index({ issuedAt: -1 }, { name: "issuedAt" });
export const Invoice = model("Invoice", invoiceSchema);

/**
 * `payments` (shared with Phase 1). No live gateway yet: payments are recorded
 * manually (`provider: "manual"`). A gateway integration later fills
 * `provider` / `providerReference` through lib/services/payment-providers.ts.
 */
const paymentSchema = new Schema(
  {
    ...tenant,
    invoiceId: { type: OID, ref: "Invoice", default: null },
    amount: { type: Number, min: 0, required: true },
    currency: { type: String, required: true, maxlength: 3 },
    status: { type: String, enum: PAYMENT_STATUSES, required: true },
    method: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
    methodLabel: nullableString(60),
    provider: { type: String, default: "manual", maxlength: 40 },
    providerReference: nullableString(120),
    paidAt: { type: Date, required: true },
    notes: nullableString(1000),
    recordedBy: { type: OID, ref: "User", default: null },
    isSample: { type: Boolean, default: false },
  },
  opts("payments", createdOnly),
);
byOrg(paymentSchema, ["paidAt", -1]);
paymentSchema.index({ paidAt: -1 }, { name: "paidAt" });
paymentSchema.index({ invoiceId: 1 }, { name: "invoiceId" });
paymentSchema.index(
  { provider: 1, providerReference: 1 },
  { name: "provider_reference_unique", unique: true, partialFilterExpression: { providerReference: { $type: "string" } } },
);
export const Payment = model("Payment", paymentSchema);

/** `usage_records` (shared with Phase 1). One record per billable source; the partial unique index stops double counting. */
const usageSchema = new Schema(
  {
    ...tenant,
    metric: { type: String, enum: ["call_minutes", "whatsapp_messages"], required: true },
    quantity: { type: Number, min: 0, required: true },
    recordedFor: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    sourceType: { type: String, enum: ["call", "whatsapp_message", "adjustment", null], default: null },
    sourceId: { type: OID, default: null },
    isSample: { type: Boolean, default: false },
  },
  opts("usage_records", createdOnly),
);
byOrg(usageSchema, ["recordedFor", 1]);
usageSchema.index({ recordedFor: 1 }, { name: "recordedFor" });
usageSchema.index(
  { organizationId: 1, metric: 1, sourceType: 1, sourceId: 1 },
  { name: "usage_source_unique", unique: true, partialFilterExpression: { sourceId: { $type: "objectId" } } },
);
export const UsageRecord = model("UsageRecord", usageSchema);

/** Named sequences (invoice numbers, Phase 1 ticket numbers). */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, required: true } }, opts("counters"));
export const Counter = model("Counter", counterSchema);
