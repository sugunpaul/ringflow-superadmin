import "server-only";

/**
 * Every Mongoose model, one per collection in the `ringflow` database.
 * Import models from here (server code only).
 */
export { User, AdminSession, PasswordResetToken, EmailVerificationToken, WorkspaceAuthToken, RateLimit } from "@/lib/db/models/identity";
export { Organization, OrganizationMember, OrganizationSettings, GreetingSettings, ClientOnboarding } from "@/lib/db/models/organization";
export { SubscriptionPlan, Subscription, SubscriptionHistory, Invoice, Payment, UsageRecord, Counter } from "@/lib/db/models/billing";
export {
  CallProviderAccount,
  WhatsappProviderAccount,
  PhoneNumber,
  CallWorkflow,
  Call,
  CallEvent,
  ConsentRecord,
  WhatsappTemplate,
  WhatsappMessage,
  Enquiry,
} from "@/lib/db/models/telephony";
export { Lead, SupportTicket, SupportReply, SupportInternalNote, Notification, AuditLog, PlatformAuditLog, PlatformSettings } from "@/lib/db/models/crm";

import * as identity from "@/lib/db/models/identity";
import * as organization from "@/lib/db/models/organization";
import * as billing from "@/lib/db/models/billing";
import * as telephony from "@/lib/db/models/telephony";
import * as crm from "@/lib/db/models/crm";
import type { Model } from "mongoose";

/** All models, for index creation and tests. */
export const ALL_MODELS: Model<unknown>[] = [identity, organization, billing, telephony, crm].flatMap((m) => Object.values(m) as Model<unknown>[]);
