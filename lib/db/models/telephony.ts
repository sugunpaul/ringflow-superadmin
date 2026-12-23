import { Mixed, OID, byOrg, model, Schema, opts, tenant, timestamps, createdOnly, trimmed, nullableString } from "@/lib/db/models/_define";
import { INTEGRATION_STATUSES } from "@/lib/constants";

/**
 * Phase 1 operational collections (calls, WhatsApp, enquiries). Written by the
 * client workspace and, later, provider webhooks. The Super Admin reads them
 * for analytics and never stores or returns provider secrets: those live only
 * in `integration_credentials`, which this app never reads.
 */

const providerFields = {
  ...tenant,
  provider: trimmed(60, true),
  displayName: trimmed(120, true),
  status: { type: String, enum: INTEGRATION_STATUSES, required: true },
  configComplete: { type: Boolean, default: false },
  health: { type: String, enum: ["unknown", "healthy", "degraded", "down"], default: "unknown" },
  /** Non-secret settings only. */
  publicConfig: { type: Mixed, default: {} },
  isDemo: { type: Boolean, required: true },
  lastCheckedAt: { type: Date, default: null },
};

const callProviderSchema = new Schema(providerFields, opts("call_provider_accounts", timestamps));
byOrg(callProviderSchema);
export const CallProviderAccount = model("CallProviderAccount", callProviderSchema);

const whatsappProviderSchema = new Schema(
  { ...providerFields, businessDisplayName: nullableString(120), senderNumber: nullableString(20) },
  opts("whatsapp_provider_accounts", timestamps),
);
byOrg(whatsappProviderSchema);
export const WhatsappProviderAccount = model("WhatsappProviderAccount", whatsappProviderSchema);

const phoneNumberSchema = new Schema(
  {
    ...tenant,
    e164: { type: String, required: true, match: /^\+[1-9][0-9]{6,14}$/ },
    label: trimmed(80, true),
    isPrimary: { type: Boolean, required: true },
    status: { type: String, enum: INTEGRATION_STATUSES, required: true },
    callProviderAccountId: { type: OID, default: null },
    isSample: { type: Boolean, required: true },
  },
  opts("phone_numbers", timestamps),
);
phoneNumberSchema.index({ e164: 1 }, { name: "e164_unique", unique: true });
byOrg(phoneNumberSchema);
export const PhoneNumber = model("PhoneNumber", phoneNumberSchema);

const workflowSchema = new Schema(
  {
    ...tenant,
    name: trimmed(120, true),
    description: trimmed(500),
    isActive: { type: Boolean, required: true },
    priority: { type: Number, min: 1, max: 1000, required: true },
    phoneNumberId: { type: OID, default: null },
    config: { type: Mixed, required: true },
    isSample: { type: Boolean, default: false },
    createdBy: { type: OID, default: null },
    updatedBy: { type: OID, default: null },
  },
  opts("call_workflows", timestamps),
);
byOrg(workflowSchema, ["priority", 1]);
export const CallWorkflow = model("CallWorkflow", workflowSchema);

const callSchema = new Schema(
  {
    ...tenant,
    phoneNumberId: { type: OID, default: null },
    workflowId: { type: OID, default: null },
    callerNumber: { type: String, required: true, maxlength: 40 },
    callerName: nullableString(120),
    direction: { type: String, enum: ["inbound", "outbound"], default: "inbound" },
    status: { type: String, enum: ["answered", "missed", "busy", "failed", "in_progress"], required: true },
    startedAt: { type: Date, required: true },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    durationSeconds: { type: Number, min: 0, required: true },
    assignedTo: { type: OID, default: null },
    notes: nullableString(4000),
    isSample: { type: Boolean, default: false },
  },
  opts("calls", timestamps),
);
byOrg(callSchema, ["startedAt", -1]);
byOrg(callSchema, ["assignedTo", 1], ["startedAt", -1]);
byOrg(callSchema, ["status", 1]);
callSchema.index({ startedAt: -1 }, { name: "startedAt" });
export const Call = model("Call", callSchema);

const callEventSchema = new Schema(
  { ...tenant, callId: { type: OID, required: true }, eventType: { type: String, required: true }, label: { type: String, required: true }, occurredAt: { type: Date, required: true } },
  opts("call_events"),
);
byOrg(callEventSchema, ["callId", 1], ["occurredAt", 1]);
export const CallEvent = model("CallEvent", callEventSchema);

const consentSchema = new Schema(
  {
    ...tenant,
    callId: { type: OID, default: null },
    enquiryId: { type: OID, default: null },
    customerNumber: { type: String, required: true },
    channel: { type: String, enum: ["whatsapp", "sms", "email"], required: true },
    status: { type: String, enum: ["granted", "declined", "withdrawn"], required: true },
    capturedVia: { type: String, enum: ["ivr_keypress", "verbal", "web_form", "manual"], required: true },
    capturedAt: { type: Date, required: true },
    isSample: { type: Boolean, default: false },
  },
  opts("consent_records"),
);
byOrg(consentSchema, ["capturedAt", -1]);
byOrg(consentSchema, ["callId", 1]);
export const ConsentRecord = model("ConsentRecord", consentSchema);

const templateSchema = new Schema(
  {
    ...tenant,
    name: { type: String, required: true, match: /^[a-z0-9_]{1,64}$/ },
    category: { type: String, enum: ["utility", "marketing", "authentication"], required: true },
    language: { type: String, required: true },
    header: nullableString(60),
    body: trimmed(1024, true),
    footer: nullableString(60),
    variables: { type: [String], default: [] },
    status: { type: String, enum: ["draft", "submitted", "approved", "rejected", "paused"], required: true },
    isSample: { type: Boolean, default: false },
    createdBy: { type: OID, default: null },
  },
  opts("whatsapp_templates", timestamps),
);
templateSchema.index({ organizationId: 1, name: 1, language: 1 }, { name: "organizationId_name_language_unique", unique: true });
export const WhatsappTemplate = model("WhatsappTemplate", templateSchema);

const messageSchema = new Schema(
  {
    ...tenant,
    templateId: { type: OID, default: null },
    customerNumber: { type: String, required: true },
    customerName: nullableString(120),
    direction: { type: String, enum: ["outbound", "inbound"], required: true },
    content: { type: String, maxlength: 4096, required: true },
    status: { type: String, enum: ["pending", "sent", "delivered", "failed"], required: true },
    failureReason: nullableString(300),
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    callId: { type: OID, default: null },
    enquiryId: { type: OID, default: null },
    isSample: { type: Boolean, default: false },
  },
  opts("whatsapp_messages", createdOnly),
);
byOrg(messageSchema, ["createdAt", -1]);
byOrg(messageSchema, ["callId", 1]);
byOrg(messageSchema, ["enquiryId", 1]);
messageSchema.index({ createdAt: -1 }, { name: "createdAt" });
export const WhatsappMessage = model("WhatsappMessage", messageSchema);

const enquirySchema = new Schema(
  {
    ...tenant,
    callId: { type: OID, default: null },
    customerName: trimmed(120, true),
    phone: nullableString(40),
    email: nullableString(254),
    source: { type: String, enum: ["missed_call", "answered_call", "whatsapp", "website", "walk_in", "other"], required: true },
    status: { type: String, enum: ["new", "contacted", "in_progress", "converted", "closed"], required: true },
    assignedTo: { type: OID, default: null },
    notes: nullableString(4000),
    followUpDate: { type: String, default: null },
    isSample: { type: Boolean, default: false },
    createdBy: { type: OID, default: null },
  },
  opts("enquiries", timestamps),
);
byOrg(enquirySchema, ["createdAt", -1]);
byOrg(enquirySchema, ["assignedTo", 1], ["createdAt", -1]);
byOrg(enquirySchema, ["callId", 1]);
export const Enquiry = model("Enquiry", enquirySchema);
