import { connectDb, getNativeDb } from "@/lib/db/connection";
import { ObjectId } from "@/lib/db/ids";
import { ClientOnboarding, Invoice, Organization, Subscription, SubscriptionHistory, SubscriptionPlan, SupportTicket } from "@/lib/db/models";
import { addDays, ymdInTz } from "@/lib/dates";
import { ONBOARDING_STEP_KEYS, type PlanFeature, type TICKET_CATEGORIES, type TICKET_PRIORITIES } from "@/lib/constants";

type TicketCategory = (typeof TICKET_CATEGORIES)[number];
type TicketPriority = (typeof TICKET_PRIORITIES)[number];
import { DEMO_ORGANIZATIONS, type DemoOrganization } from "./organizations";
import { phase1PasswordHash } from "./phase1-password";
import { createSampleOrganization, deleteSampleOrganization } from "./sample-data";

/**
 * Idempotent demo seed, shared by `npm run seed:demo` and the test suite.
 *
 * 1. Sample plans (Starter, Professional, Enterprise) if those codes don't exist.
 * 2. Sunrise Hotel and Green Valley Resorts, generated exactly like Phase 1's
 *    seed (scripts/demo/sample-data.ts), each completely independent.
 * 3. The Super Admin's view of them: account status, primary contact, plan
 *    link, subscription history, onboarding, an open invoice and an open ticket.
 * 4. A few sample sales leads.
 *
 * Everything is flagged isSample / labelled SAMPLE DATA. Demo integrations are
 * `demo_only` / `not_connected`, never live. Running it again changes nothing
 * (except re-setting the demo users' password); `reset` recreates the demo orgs.
 * It never creates a Super Admin: that's `npm run setup:super-admin`.
 */

export interface SeedOptions {
  /** Password for the demo CLIENT logins (Phase 1 workspace). */
  password: string;
  reset?: boolean;
  now?: Date;
  log?: (line: string) => void;
}

export interface SeededOrganization {
  id: ObjectId;
  name: string;
  slug: string;
  created: boolean;
  adminEmail: string;
}

const SAMPLE_PLANS = [
  {
    code: "starter",
    name: "Starter",
    description: "One location getting started with missed-call follow-up.",
    monthlyPrice: 59,
    yearlyPrice: 590,
    includedCallMinutes: 600,
    whatsappMessageLimit: 500,
    phoneNumberLimit: 1,
    teamMemberLimit: 5,
    features: ["whatsapp_followups", "enquiry_management", "call_automation"],
    sortOrder: 10,
  },
  {
    code: "professional",
    name: "Professional",
    description: "Busy teams with several numbers and workflows.",
    monthlyPrice: 149,
    yearlyPrice: 1490,
    includedCallMinutes: 1500,
    whatsappMessageLimit: 1000,
    phoneNumberLimit: 3,
    teamMemberLimit: 10,
    features: ["whatsapp_followups", "enquiry_management", "call_automation", "whatsapp_templates", "team_access", "reports", "multi_location"],
    sortOrder: 20,
  },
  {
    code: "enterprise",
    name: "Enterprise",
    description: "Multi-site businesses that need priority support.",
    monthlyPrice: 399,
    yearlyPrice: 3990,
    includedCallMinutes: 5000,
    whatsappMessageLimit: 5000,
    phoneNumberLimit: 10,
    teamMemberLimit: 50,
    features: ["whatsapp_followups", "enquiry_management", "call_automation", "whatsapp_templates", "team_access", "reports", "multi_location", "custom_workflows", "priority_support", "dedicated_manager"],
    sortOrder: 30,
  },
] as const;

const SAMPLE_LEADS = [
  { businessName: "Harbour View B&B", contactPerson: "Priya Shah", email: "priya.shah@harbourview.example.com", phone: "+44 7700 900111", industry: "Hospitality", status: "new", source: "demo_request", daysAgo: 1, followUp: null, requirements: "Misses calls at breakfast time; wants WhatsApp follow-up." },
  { businessName: "Lakeside Dental Clinic", contactPerson: "Tom Ellis", email: "tom.ellis@lakeside-dental.example.com", phone: "+44 7700 900112", industry: "Healthcare", status: "contacted", source: "contact", daysAgo: 4, followUp: 0, requirements: "Two receptionists, about 80 calls a day." },
  { businessName: "Northgate Motors", contactPerson: "Hannah Cole", email: "hannah.cole@northgate.example.com", phone: "+44 7700 900113", industry: "Automotive", status: "qualified", source: "demo_request", daysAgo: 9, followUp: 2, requirements: "Service bookings by phone; three sites." },
  { businessName: "Bluebell Nursery", contactPerson: "Marcus Reid", email: "marcus.reid@bluebell.example.com", phone: "+44 7700 900114", industry: "Education", status: "proposal_sent", source: "manual", daysAgo: 15, followUp: 3, requirements: "Parents call during drop-off; needs after-hours messages." },
  { businessName: "Copper Kettle Café", contactPerson: "Isabel Moore", email: "isabel.moore@copperkettle.example.com", phone: null, industry: "Hospitality", status: "lost", source: "contact", daysAgo: 30, followUp: null, requirements: "Small café; decided it was too early." },
] as const;

const SAMPLE_TICKETS: Record<string, { subject: string; description: string; category: TicketCategory; priority: TicketPriority }> = {
  "sunrise-hotel": {
    subject: "WhatsApp follow-ups show as failed for some callers",
    description: "Several missed-call follow-ups this week show as failed. Is this the caller's number or our setup? (SAMPLE DATA)",
    category: "technical",
    priority: "high",
  },
  "green-valley-resorts": {
    subject: "Question about the phone number setup invoice",
    description: "We received an invoice for setting up an extra number. Can you confirm what it covers? (SAMPLE DATA)",
    category: "billing",
    priority: "normal",
  },
};

export async function seedDemo(options: SeedOptions): Promise<{ organizations: SeededOrganization[]; plans: number; leads: number }> {
  const log = options.log ?? (() => {});
  const now = options.now ?? new Date();
  await connectDb();
  const db = await getNativeDb();
  const passwordHash = await phase1PasswordHash(options.password);

  const plans = await ensureSamplePlans(now);
  const users = db.collection<{ _id: ObjectId; email: string; fullName: string; passwordHash: string; businessName: string; platformRole?: string }>("users");

  async function ensureUser(email: string, fullName: string, businessName: string): Promise<ObjectId> {
    const existing = await users.findOne({ email }, { projection: { platformRole: 1 } });
    // A demo login must never take over a Super Admin account.
    if (existing?.platformRole === "super_admin") throw new Error(`${email} is a Super Admin account; refusing to use it as a demo login`);
    const r = await users.findOneAndUpdate(
      { email },
      { $set: { passwordHash, fullName, updatedAt: now }, $setOnInsert: { email, businessName, createdAt: now }, $max: { emailVerifiedAt: now } },
      { upsert: true, returnDocument: "after" },
    );
    if (!r) throw new Error(`could not create ${email}`);
    return r._id;
  }

  const seeded: SeededOrganization[] = [];
  for (const org of DEMO_ORGANIZATIONS) {
    let existing = await Organization.findOne({ slug: org.slug }, { isSample: 1 }).lean();
    if (existing && !existing.isSample) throw new Error(`${org.slug} exists and is not sample data; refusing to touch it`);
    if (existing && options.reset) {
      await deleteDemoOrganization(existing._id, org.slug);
      existing = null;
    }
    const members = [];
    for (const user of org.users) {
      members.push({ userId: await ensureUser(user.email, user.fullName, org.name), fullName: user.fullName, jobTitle: user.jobTitle, role: user.role, permissions: user.permissions });
    }
    const id = existing?._id ?? (await createSampleOrganization(db, { ...org, members }, now));
    const plan = plans.get(org.plan.plan_id);
    if (!plan) throw new Error(`plan ${org.plan.plan_id} is missing`);
    const admin = org.users.find((u) => u.role === "client_admin")!;
    await enrichOrganization(id, org, plan, members.find((m) => m.role === "client_admin")!.userId, admin, now);
    seeded.push({ id, name: org.name, slug: org.slug, created: !existing, adminEmail: admin.email });
    log(`${existing ? "=" : "+"} ${org.name} (${id.toHexString()})${existing ? " already existed; Super Admin fields checked" : ""}`);
  }

  const leads = await ensureSampleLeads(now);
  return { organizations: seeded, plans: plans.size, leads };
}

type PlanRecord = { _id: ObjectId; code: string; phoneNumberLimit: number; features: string[]; trialDays: number };

async function ensureSamplePlans(now: Date): Promise<Map<string, PlanRecord>> {
  for (const p of SAMPLE_PLANS) {
    await SubscriptionPlan.updateOne(
      { code: p.code },
      {
        $setOnInsert: {
          ...p,
          features: [...p.features] as PlanFeature[],
          currency: "GBP",
          usageLimits: { hardLimit: false, overageCallMinuteRate: 0.05, overageMessageRate: 0.04 },
          trialDays: 14,
          isActive: true,
          isPublic: true,
          isSample: true,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, timestamps: false },
    );
  }
  const docs = await SubscriptionPlan.find({ code: { $in: SAMPLE_PLANS.map((p) => p.code) } }, { code: 1, phoneNumberLimit: 1, features: 1, trialDays: 1 }).lean();
  return new Map(docs.map((d) => [d.code, { _id: d._id, code: d.code, phoneNumberLimit: d.phoneNumberLimit, features: d.features as string[], trialDays: d.trialDays }]));
}

async function enrichOrganization(orgId: ObjectId, org: DemoOrganization, plan: PlanRecord, adminId: ObjectId, admin: { fullName: string; email: string }, now: Date) {
  const tz = String(org.settings.timezone ?? "Europe/London");
  const today = ymdInTz(now, tz);

  await Organization.updateOne({ _id: orgId, status: { $exists: false } }, { $set: { status: "active", statusReason: null } }, { timestamps: false });
  await Organization.updateOne(
    { _id: orgId, "primaryContact.email": { $exists: false } },
    { $set: { industry: "Hospitality", country: String(org.settings.country ?? "United Kingdom"), primaryContact: { name: admin.fullName, email: admin.email, phone: String(org.settings.business_phone ?? "") || null } } },
    { timestamps: false },
  );

  // Link Phase 1's plan code to the plan document and fill in the Super Admin terms.
  await Subscription.updateOne(
    { organizationId: orgId, $or: [{ planRef: { $exists: false } }, { planRef: null }] },
    { $set: { planRef: plan._id, phoneNumberLimit: plan.phoneNumberLimit, features: plan.features, trialEndsAt: null, canceledAt: null } },
    { timestamps: false },
  );
  const sub = await Subscription.findOne({ organizationId: orgId }).lean();
  if (sub && !(await SubscriptionHistory.exists({ organizationId: orgId }))) {
    await SubscriptionHistory.create({
      organizationId: orgId,
      subscriptionId: sub._id,
      changeType: "created",
      from: null,
      to: { planId: sub.planId, planName: sub.planName, status: sub.status, billingInterval: sub.billingInterval, priceAmount: sub.priceAmount, currency: sub.currency },
      reason: "Demo account (SAMPLE DATA)",
      changedBy: null,
      effectiveAt: sub.createdAt ?? now,
      isSample: true,
    });
  }

  const done = new Set(["account_created", "admin_accepted", "business_settings", "phone_number", "workflow"]);
  await ClientOnboarding.updateOne(
    { organizationId: orgId },
    {
      $setOnInsert: {
        organizationId: orgId,
        steps: ONBOARDING_STEP_KEYS.map((key) => ({ key, completed: done.has(key), completedAt: done.has(key) ? now : null, completedBy: null })),
        status: "in_progress",
        notes: "SAMPLE DATA: providers stay in demo mode until live integrations are enabled.",
        isSample: true,
      },
    },
    { upsert: true },
  );

  // One open invoice per client so outstanding balances show up (Green Valley's is overdue).
  const code = org.slug.split("-").map((w) => w[0]).join("").toUpperCase();
  const invoiceNumber = `SAMPLE-${code}-OPEN-${orgId.toHexString().slice(-4).toUpperCase()}`;
  if (!(await Invoice.exists({ invoiceNumber }))) {
    const overdue = org.slug === "green-valley-resorts";
    const issuedAt = new Date(now.getTime() - (overdue ? 20 : 3) * 86_400_000);
    const amount = overdue ? 25 : org.plan.plan_price;
    const description = overdue ? "Additional phone number setup" : `${org.plan.plan_name} plan (current period)`;
    await Invoice.create({
      organizationId: orgId,
      invoiceNumber,
      periodStart: overdue ? addDays(today, -20) : `${today.slice(0, 7)}-01`,
      periodEnd: overdue ? addDays(today, -20) : addDays(`${today.slice(0, 7)}-01`, 27),
      amount,
      currency: "GBP",
      status: "open",
      issuedAt,
      dueAt: new Date(issuedAt.getTime() + 14 * 86_400_000),
      paidAt: null,
      lineItems: [{ description, quantity: 1, unitAmount: amount }],
      notes: "SAMPLE DATA",
      isSample: true,
    });
  }

  const ticket = SAMPLE_TICKETS[org.slug];
  if (ticket && !(await SupportTicket.exists({ organizationId: orgId, subject: ticket.subject }))) {
    const counter = await (await getNativeDb())
      .collection<{ _id: string; seq: number }>("counters")
      .findOneAndUpdate({ _id: "support_ticket_number" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
    await SupportTicket.create({
      organizationId: orgId,
      number: counter?.seq ?? 1,
      ...ticket,
      status: "open",
      createdBy: adminId,
      assignedTo: null,
      lastReplyAt: null,
      isSample: true,
    });
  }
}

async function ensureSampleLeads(now: Date): Promise<number> {
  const leads = (await getNativeDb()).collection("leads");
  const today = ymdInTz(now, "Europe/London");
  let created = 0;
  for (const l of SAMPLE_LEADS) {
    if (await leads.findOne({ email: l.email, isSample: true })) continue;
    const createdAt = new Date(now.getTime() - l.daysAgo * 86_400_000);
    await leads.insertOne({
      source: l.source,
      status: l.status,
      businessName: l.businessName,
      contactPerson: l.contactPerson,
      email: l.email,
      phone: l.phone,
      industry: l.industry,
      locations: null,
      dailyCalls: null,
      preferredContactMethod: "email",
      requirements: l.requirements,
      notes: "SAMPLE DATA",
      statusHistory: [{ status: l.status, at: createdAt }],
      assignedTo: null,
      followUpDate: l.followUp === null ? null : addDays(today, l.followUp),
      convertedOrganizationId: null,
      isSample: true,
      createdBy: null,
      createdAt,
      updatedAt: createdAt,
    });
    created++;
  }
  return created;
}

/** Removes a demo organization with everything Phase 1 and the Super Admin store for it. */
async function deleteDemoOrganization(orgId: ObjectId, slug: string) {
  const db = await getNativeDb();
  for (const name of ["client_onboarding", "subscription_history", "support_internal_notes"]) await db.collection(name).deleteMany({ organizationId: orgId });
  await deleteSampleOrganization(db, slug);
}
