import { Mixed, OID, model, Schema, opts, tenant, timestamps, trimmed, nullableString } from "@/lib/db/models/_define";
import { MEMBER_ROLES, MEMBER_STATUSES, ONBOARDING_STEP_KEYS, ORG_STATUSES, TENANT_PERMISSIONS } from "@/lib/constants";

/**
 * `organizations` (shared with Phase 1: name, slug and isSample are required
 * by its validator). Super Admin adds the account status and primary contact.
 * Documents created by Phase 1 have no `status`: they count as active.
 */
const organizationSchema = new Schema(
  {
    name: trimmed(200, true),
    slug: { type: String, required: true, match: /^[a-z0-9][a-z0-9-]{1,63}$/ },
    isSample: { type: Boolean, required: true, default: false },
    status: { type: String, enum: ORG_STATUSES, default: "active" },
    statusReason: nullableString(500),
    statusChangedAt: { type: Date, default: null },
    statusChangedBy: { type: OID, ref: "User", default: null },
    industry: nullableString(80),
    country: nullableString(80),
    primaryContact: {
      name: nullableString(120),
      email: nullableString(254),
      phone: nullableString(40),
    },
    createdBy: { type: OID, ref: "User", default: null },
  },
  opts("organizations", timestamps),
);
organizationSchema.index({ slug: 1 }, { name: "slug_unique", unique: true });
organizationSchema.index({ status: 1, createdAt: -1 }, { name: "status_createdAt" });
organizationSchema.index({ createdAt: -1 }, { name: "createdAt" });
organizationSchema.index({ name: 1 }, { name: "name" });
export const Organization = model("Organization", organizationSchema);

const memberSchema = new Schema(
  {
    ...tenant,
    userId: { type: OID, ref: "User", required: true },
    role: { type: String, enum: MEMBER_ROLES, required: true },
    status: { type: String, enum: MEMBER_STATUSES, required: true },
    permissions: { type: [{ type: String, enum: TENANT_PERMISSIONS }], default: [] },
    jobTitle: nullableString(80),
    invitedBy: { type: OID, ref: "User", default: null },
    lastActiveAt: { type: Date, default: null },
  },
  opts("organization_members", timestamps),
);
memberSchema.index({ organizationId: 1, userId: 1 }, { name: "organizationId_userId_unique", unique: true });
memberSchema.index({ userId: 1, status: 1 }, { name: "userId_status" });
memberSchema.index({ organizationId: 1, role: 1, status: 1 }, { name: "organizationId_role_status" });
export const OrganizationMember = model("OrganizationMember", memberSchema);

const settingsSchema = new Schema(
  {
    ...tenant,
    businessEmail: nullableString(254),
    businessPhone: nullableString(40),
    addressLine1: nullableString(200),
    addressLine2: nullableString(200),
    city: nullableString(120),
    region: nullableString(120),
    postalCode: nullableString(20),
    country: nullableString(80),
    website: { type: String, default: null, match: /^https?:\/\// },
    timezone: { type: String, required: true, maxlength: 64 },
    workingDays: { type: [{ type: Number, min: 1, max: 7 }], default: [1, 2, 3, 4, 5] },
    openingTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    closingTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    defaultLanguage: { type: String, default: "en" },
    notificationPreferences: { type: Mixed, default: {} },
    updatedBy: { type: OID, ref: "User", default: null },
    updatedAt: { type: Date, required: true },
  },
  opts("organization_settings"),
);
settingsSchema.index({ organizationId: 1 }, { name: "organizationId_unique", unique: true });
export const OrganizationSettings = model("OrganizationSettings", settingsSchema);

/** Phase 1's greeting settings: created with defaults for new clients so the workspace has a starting point. */
const greetingSchema = new Schema(
  {
    ...tenant,
    businessGreeting: trimmed(500),
    welcomeMessage: trimmed(1000),
    language: { type: String, required: true },
    voiceGender: { type: String, enum: ["female", "male", "neutral"], required: true },
    voiceStyle: { type: String, enum: ["warm", "professional", "energetic", "calm"], required: true },
    speakingRate: { type: Number, min: 0.5, max: 1.5, required: true },
    namePronunciation: trimmed(200),
    businessHoursGreeting: trimmed(500),
    afterHoursGreeting: trimmed(500),
    holidayGreeting: trimmed(500),
    fallbackMessage: trimmed(500),
    updatedBy: { type: OID, ref: "User", default: null },
    updatedAt: { type: Date, required: true },
  },
  opts("greeting_settings"),
);
greetingSchema.index({ organizationId: 1 }, { name: "organizationId_unique", unique: true });
export const GreetingSettings = model("GreetingSettings", greetingSchema);

/** Onboarding checklist per client, maintained by Super Admins. */
const onboardingSchema = new Schema(
  {
    ...tenant,
    steps: [
      {
        _id: false,
        key: { type: String, enum: ONBOARDING_STEP_KEYS, required: true },
        completed: { type: Boolean, required: true, default: false },
        completedAt: { type: Date, default: null },
        completedBy: { type: OID, ref: "User", default: null },
      },
    ],
    status: { type: String, enum: ["not_started", "in_progress", "completed"], required: true },
    notes: nullableString(2000),
    isSample: { type: Boolean, default: false },
  },
  opts("client_onboarding", timestamps),
);
onboardingSchema.index({ organizationId: 1 }, { name: "organizationId_unique", unique: true });
onboardingSchema.index({ status: 1 }, { name: "status" });
export const ClientOnboarding = model("ClientOnboarding", onboardingSchema);
