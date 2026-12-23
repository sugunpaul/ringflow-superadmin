/**
 * Enumerations shared by the models, validation and UI. Values that already
 * exist in Phase 1 (ringflow-admin / ringflow-main) are copied exactly: the
 * collections and their validators are shared.
 */

// --- Organizations / clients ----------------------------------------------------
export const ORG_STATUSES = ["active", "suspended"] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

/** Derived for display and filters: suspended wins, then a trialing subscription. */
export const ACCOUNT_STATUSES = ["active", "trial", "suspended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const INDUSTRIES = [
  "Hotels",
  "Resorts",
  "Airbnb and Vacation Rentals",
  "Real Estate",
  "Hospitals and Clinics",
  "Travel Agencies",
  "Restaurants",
  "Education",
  "Retail",
  "Professional Services",
  "Other",
] as const;

// --- Phase 1 membership roles and permissions (ringflow-admin/lib/auth/permissions.ts)
export const MEMBER_ROLES = ["client_admin", "client_staff"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
export const MEMBER_STATUSES = ["invited", "active", "inactive"] as const;
export const TENANT_PERMISSIONS = [
  "view_calls",
  "manage_calls",
  "view_enquiries",
  "manage_enquiries",
  "view_whatsapp",
  "manage_whatsapp",
  "view_reports",
  "manage_team",
  "manage_workflows",
  "manage_integrations",
  "manage_billing",
] as const;
export type TenantPermission = (typeof TENANT_PERMISSIONS)[number];

// --- Platform roles (server-controlled; never accepted from a request) -------------
export const PLATFORM_ROLES = ["super_admin"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

// --- Plans and subscriptions -------------------------------------------------------------
export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "canceled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
export const SUBSCRIPTION_CHANGE_TYPES = ["created", "upgrade", "downgrade", "plan_change", "interval_change", "status_change", "trial_extended", "renewed", "cancel_scheduled", "cancel_unscheduled"] as const;
export type SubscriptionChangeType = (typeof SUBSCRIPTION_CHANGE_TYPES)[number];

/** Feature permissions a plan can grant. */
export const PLAN_FEATURES = [
  { key: "call_automation", label: "Call automation workflows" },
  { key: "whatsapp_followups", label: "WhatsApp follow-ups" },
  { key: "whatsapp_templates", label: "WhatsApp templates" },
  { key: "enquiry_management", label: "Enquiry management" },
  { key: "team_access", label: "Team access and assignment" },
  { key: "reports", label: "Reports and exports" },
  { key: "multi_location", label: "Multiple locations and numbers" },
  { key: "custom_workflows", label: "Custom workflows" },
  { key: "priority_support", label: "Priority support" },
  { key: "dedicated_manager", label: "Dedicated account manager" },
] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number]["key"];
export const PLAN_FEATURE_KEYS = PLAN_FEATURES.map((f) => f.key) as unknown as readonly [PlanFeature, ...PlanFeature[]];

export const CURRENCIES = ["GBP", "USD", "EUR", "INR", "AED"] as const;

// --- Billing ----------------------------------------------------------------------------------
export const INVOICE_STATUSES = ["draft", "open", "paid", "void", "uncollectible"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const PAYMENT_STATUSES = ["succeeded", "failed", "pending", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_METHODS = ["bank_transfer", "card", "cash", "cheque", "upi", "other"] as const;

// --- Leads (shared with ringflow-main's website forms) ---------------------------------------
export const LEAD_STATUSES = ["new", "contacted", "qualified", "demo_scheduled", "proposal_sent", "converted", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_SOURCES = ["demo_request", "contact", "manual"] as const;
export const CONTACT_METHODS = ["email", "phone", "whatsapp"] as const;

// --- Support ---------------------------------------------------------------------------------------
export const TICKET_STATUSES = ["open", "in_progress", "awaiting_customer", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const TICKET_CATEGORIES = ["general", "billing", "technical", "integrations", "account"] as const;

// --- Integrations ------------------------------------------------------------------------------------
export const INTEGRATION_STATUSES = ["not_connected", "demo_only", "configured", "error", "live"] as const;

// --- Onboarding ----------------------------------------------------------------------------------------
export const ONBOARDING_STEPS = [
  { key: "account_created", label: "Organization and Client Admin created" },
  { key: "admin_accepted", label: "Client Admin accepted the invitation" },
  { key: "business_settings", label: "Business settings completed" },
  { key: "phone_number", label: "Phone number assigned" },
  { key: "call_provider", label: "Call provider configured" },
  { key: "whatsapp_provider", label: "WhatsApp provider configured" },
  { key: "workflow", label: "Call workflow configured" },
  { key: "go_live", label: "Go-live review completed" },
] as const;
export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];
export const ONBOARDING_STEP_KEYS = ONBOARDING_STEPS.map((s) => s.key) as unknown as readonly [OnboardingStepKey, ...OnboardingStepKey[]];

export const PAGE_SIZE = 20;

export const SAMPLE_DATA_LABEL = "SAMPLE DATA";
