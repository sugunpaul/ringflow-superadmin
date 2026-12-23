import { Mixed, OID, byOrg, model, Schema, opts, tenant, timestamps, createdOnly, trimmed, nullableString } from "@/lib/db/models/_define";
import { CONTACT_METHODS, LEAD_SOURCES, LEAD_STATUSES, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/constants";

/**
 * `leads` (shared with ringflow-main, whose website forms insert them). The
 * Super Admin adds the sales fields: owner, follow-up date and status history.
 */
const leadSchema = new Schema(
  {
    source: { type: String, enum: LEAD_SOURCES, required: true },
    status: { type: String, enum: LEAD_STATUSES, required: true },
    businessName: nullableString(200),
    contactPerson: trimmed(120, true),
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, match: /^[^@\s]+@[^@\s]+\.[^@\s]+$/ },
    phone: nullableString(40),
    industry: nullableString(80),
    locations: nullableString(40),
    dailyCalls: nullableString(40),
    preferredContactMethod: { type: String, enum: [...CONTACT_METHODS, null], default: null },
    requirements: nullableString(4000),
    notes: nullableString(10000),
    statusHistory: [{ _id: false, status: { type: String, enum: LEAD_STATUSES, required: true }, at: { type: Date, required: true }, by: { type: OID, default: undefined } }],
    assignedTo: { type: OID, ref: "User", default: null },
    followUpDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    convertedOrganizationId: { type: OID, ref: "Organization", default: null },
    isSample: { type: Boolean, default: undefined },
    createdBy: { type: OID, ref: "User", default: null },
  },
  opts("leads", timestamps),
);
leadSchema.index({ status: 1, createdAt: -1 }, { name: "status_createdAt" });
leadSchema.index({ createdAt: -1 }, { name: "createdAt" });
leadSchema.index({ email: 1 }, { name: "email" });
leadSchema.index({ assignedTo: 1, status: 1 }, { name: "assignedTo_status" });
leadSchema.index({ followUpDate: 1 }, { name: "followUpDate", partialFilterExpression: { followUpDate: { $type: "string" } } });
export const Lead = model("Lead", leadSchema);

/** `support_tickets` (shared with Phase 1: clients open tickets from their workspace). */
const ticketSchema = new Schema(
  {
    ...tenant,
    number: { type: Number, required: true },
    subject: { type: String, trim: true, minlength: 3, maxlength: 160, required: true },
    description: trimmed(5000, true),
    category: { type: String, enum: TICKET_CATEGORIES, required: true },
    priority: { type: String, enum: TICKET_PRIORITIES, required: true },
    status: { type: String, enum: TICKET_STATUSES, required: true },
    createdBy: { type: OID, default: null },
    /** Super Admin who owns the ticket. */
    assignedTo: { type: OID, ref: "User", default: null },
    lastReplyAt: { type: Date, default: null },
    isSample: { type: Boolean, default: false },
  },
  opts("support_tickets", timestamps),
);
ticketSchema.index({ number: 1 }, { name: "number_unique", unique: true });
byOrg(ticketSchema, ["updatedAt", -1]);
ticketSchema.index({ status: 1, priority: 1, updatedAt: -1 }, { name: "status_priority_updatedAt" });
export const SupportTicket = model("SupportTicket", ticketSchema);

/** Replies visible to the client (Phase 1 shows every reply of a ticket to its organization). */
const replySchema = new Schema(
  {
    ...tenant,
    ticketId: { type: OID, ref: "SupportTicket", required: true },
    authorId: { type: OID, default: null },
    authorType: { type: String, enum: ["customer", "support"], required: true },
    authorName: trimmed(120),
    body: trimmed(5000, true),
    isSample: { type: Boolean, default: false },
  },
  opts("support_replies", createdOnly),
);
byOrg(replySchema, ["ticketId", 1], ["createdAt", 1]);
export const SupportReply = model("SupportReply", replySchema);

/**
 * Internal notes are a separate collection on purpose: Phase 1 sends every
 * `support_replies` document of a ticket to the client's browser, so an
 * "internal" flag there would leak.
 */
const internalNoteSchema = new Schema(
  {
    ...tenant,
    ticketId: { type: OID, ref: "SupportTicket", required: true },
    authorId: { type: OID, ref: "User", required: true },
    authorName: trimmed(120),
    body: trimmed(5000, true),
  },
  opts("support_internal_notes", createdOnly),
);
internalNoteSchema.index({ ticketId: 1, createdAt: 1 }, { name: "ticketId_createdAt" });
export const SupportInternalNote = model("SupportInternalNote", internalNoteSchema);

/** `notifications` (shared with Phase 1: shown in the client workspace bell). Super Admin broadcasts carry broadcastId. */
const notificationSchema = new Schema(
  {
    ...tenant,
    userId: { type: OID, ref: "User", required: true },
    category: { type: String, default: "system", maxlength: 40 },
    title: trimmed(160, true),
    body: trimmed(1000),
    link: { type: String, default: null, match: /^\/app\// },
    readAt: { type: Date, default: null },
    broadcastId: { type: OID, default: undefined },
    sentBy: { type: OID, ref: "User", default: undefined },
    isSample: { type: Boolean, default: false },
  },
  opts("notifications", createdOnly),
);
byOrg(notificationSchema, ["userId", 1], ["createdAt", -1]);
notificationSchema.index({ broadcastId: 1 }, { name: "broadcastId", partialFilterExpression: { broadcastId: { $type: "objectId" } } });
export const Notification = model("Notification", notificationSchema);

/**
 * `audit_logs` (shared with Phase 1; organizationId is required by its
 * validator). Super Admin actions on a client are written here with
 * actorType "super_admin", so they appear in that client's own activity log.
 * Platform-wide actions go to platform_audit_logs.
 */
const auditSchema = new Schema(
  {
    ...tenant,
    actorId: { type: OID, default: null },
    actorType: { type: String, enum: ["super_admin", "client_user", "system"], default: undefined },
    action: { type: String, maxlength: 80, required: true },
    entityType: { type: String, maxlength: 60, required: true },
    entityId: { type: OID, default: null },
    summary: { type: String, maxlength: 300, required: true },
    details: { type: Mixed, default: {} },
  },
  opts("audit_logs", createdOnly),
);
byOrg(auditSchema, ["createdAt", -1]);
byOrg(auditSchema, ["actorId", 1], ["createdAt", -1]);
auditSchema.index({ createdAt: -1 }, { name: "createdAt" });
export const AuditLog = model("AuditLog", auditSchema);

const platformAuditSchema = new Schema(
  {
    actorId: { type: OID, ref: "User", default: null },
    actorEmail: { type: String, maxlength: 254, default: null },
    action: { type: String, maxlength: 80, required: true },
    entityType: { type: String, maxlength: 60, required: true },
    entityId: { type: OID, default: null },
    organizationId: { type: OID, default: null },
    summary: { type: String, maxlength: 300, required: true },
    details: { type: Mixed, default: {} },
    ip: { type: String, maxlength: 64, default: null },
    userAgent: { type: String, maxlength: 300, default: null },
  },
  opts("platform_audit_logs", createdOnly),
);
platformAuditSchema.index({ createdAt: -1 }, { name: "createdAt" });
platformAuditSchema.index({ actorId: 1, createdAt: -1 }, { name: "actorId_createdAt" });
platformAuditSchema.index({ action: 1, createdAt: -1 }, { name: "action_createdAt" });
export const PlatformAuditLog = model("PlatformAuditLog", platformAuditSchema);

/** Platform-wide settings: a single document with key "platform". */
const platformSettingsSchema = new Schema(
  {
    key: { type: String, required: true, enum: ["platform"] },
    platform: {
      name: { type: String, maxlength: 80, default: "RingFlow" },
      supportEmail: nullableString(254),
      supportPhone: nullableString(40),
      website: nullableString(200),
      timezone: { type: String, maxlength: 64, default: "Europe/London" },
    },
    branding: {
      primaryColor: { type: String, match: /^#[0-9a-fA-F]{6}$/, default: "#1b274a" },
      accentColor: { type: String, match: /^#[0-9a-fA-F]{6}$/, default: "#0f9b8e" },
      logoUrl: nullableString(500),
      emailFooter: nullableString(300),
    },
    defaults: {
      planCode: { type: String, maxlength: 40, default: null },
      trialDays: { type: Number, min: 0, max: 90, default: 14 },
      currency: { type: String, maxlength: 3, default: "GBP" },
      billingInterval: { type: String, enum: ["month", "year"], default: "month" },
      invoiceDueDays: { type: Number, min: 0, max: 120, default: 14 },
    },
    notifications: {
      emailOnNewLead: { type: Boolean, default: true },
      emailOnNewTicket: { type: Boolean, default: true },
      emailOnFailedPayment: { type: Boolean, default: true },
      alertEmail: nullableString(254),
    },
    security: {
      sessionHours: { type: Number, min: 1, max: 24, default: 8 },
      idleTimeoutMinutes: { type: Number, min: 5, max: 240, default: 60 },
      maxLoginAttempts: { type: Number, min: 3, max: 50, default: 10 },
      passwordMinLength: { type: Number, min: 12, max: 128, default: 12 },
    },
    config: {
      maintenanceMode: { type: Boolean, default: false },
      allowClientSignups: { type: Boolean, default: true },
    },
    updatedBy: { type: OID, ref: "User", default: null },
  },
  opts("platform_settings", timestamps),
);
platformSettingsSchema.index({ key: 1 }, { name: "key_unique", unique: true });
export const PlatformSettings = model("PlatformSettings", platformSettingsSchema);
