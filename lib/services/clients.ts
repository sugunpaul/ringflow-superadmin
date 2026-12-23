import "server-only";

import type { ClientSession, PipelineStage } from "mongoose";
import { conflict, notFound } from "@/lib/api/errors";
import { generateToken, hashToken, unusablePasswordHash } from "@/lib/auth/crypto";
import { connectDb, withTransaction } from "@/lib/db/connection";
import { ObjectId, serialize, toObjectId } from "@/lib/db/ids";
import {
  AuditLog,
  Call,
  CallProviderAccount,
  ClientOnboarding,
  GreetingSettings,
  Invoice,
  Organization,
  OrganizationMember,
  OrganizationSettings,
  Payment,
  PhoneNumber,
  Subscription,
  SupportTicket,
  UsageRecord,
  User,
  WhatsappMessage,
  WhatsappProviderAccount,
  WorkspaceAuthToken,
} from "@/lib/db/models";
import { addDays, zonedDayStart } from "@/lib/dates";
import { serverEnv } from "@/lib/env.server";
import { sendEmail } from "@/lib/mail";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { calendar, findOrganization, skipFor, userDirectory, type Page } from "@/lib/services/common";
import { assignPlan, loadActivePlan } from "@/lib/services/subscriptions";
import { escapeRegex } from "@/lib/validation/common";
import type { CreateClientInput, ListClientsQuery, UpdateClientInput } from "@/lib/validation/clients";
import { ONBOARDING_STEPS, PAGE_SIZE, type AccountStatus, type OnboardingStepKey } from "@/lib/constants";
import { slugify } from "@/lib/utils";

const INVITE_DAYS = 7;

// =============================================================================
// List
// =============================================================================

export interface ClientRow {
  id: string;
  name: string;
  slug: string;
  isSample: boolean;
  accountStatus: AccountStatus;
  industry: string | null;
  createdAt: string;
  contact: { name: string | null; email: string | null; phone: string | null };
  plan: { id: string | null; name: string | null; status: string | null } ;
  usage: { callMinutes: number; messages: number };
}

const ACCOUNT_STATUS_EXPR = {
  $cond: [{ $eq: ["$status", "suspended"] }, "suspended", { $cond: [{ $eq: ["$sub.status", "trialing"] }, "trial", "active"] }],
};

/** Current-month usage (call minutes, WhatsApp messages) from usage_records. */
function usageLookup(monthStart: string, monthEnd: string): PipelineStage[] {
  return [
    {
      $lookup: {
        from: "usage_records",
        let: { org: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$organizationId", "$$org"] }, recordedFor: { $gte: monthStart, $lte: monthEnd } } },
          { $group: { _id: "$metric", total: { $sum: "$quantity" } } },
        ],
        as: "usageByMetric",
      },
    },
    {
      $addFields: {
        usage: {
          callMinutes: { $sum: { $map: { input: { $filter: { input: "$usageByMetric", cond: { $eq: ["$$this._id", "call_minutes"] } } }, in: "$$this.total" } } },
          messages: { $sum: { $map: { input: { $filter: { input: "$usageByMetric", cond: { $eq: ["$$this._id", "whatsapp_messages"] } } }, in: "$$this.total" } } },
        },
      },
    },
  ];
}

/** Primary contact: the stored contact, falling back to the first Client Admin's account. */
const contactLookup: PipelineStage[] = [
  {
    $lookup: {
      from: "organization_members",
      let: { org: "$_id" },
      pipeline: [
        { $match: { $expr: { $eq: ["$organizationId", "$$org"] }, role: "client_admin" } },
        { $sort: { createdAt: 1 } },
        { $limit: 1 },
        { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "user", pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
        { $unwind: "$user" },
        { $project: { _id: 0, name: "$user.fullName", email: "$user.email" } },
      ],
      as: "adminContact",
    },
  },
  { $addFields: { adminContact: { $first: "$adminContact" } } },
];

export async function listClients(q: ListClientsQuery): Promise<Page<ClientRow>> {
  await connectDb();
  const cal = await calendar();
  const match: Record<string, unknown> = {};
  if (q.q) match.$or = [{ name: { $regex: escapeRegex(q.q), $options: "i" } }, { slug: { $regex: escapeRegex(q.q), $options: "i" } }, { "primaryContact.email": { $regex: escapeRegex(q.q), $options: "i" } }];
  if (q.from || q.to) {
    match.createdAt = {
      ...(q.from ? { $gte: zonedDayStart(q.from, cal.tz) } : {}),
      ...(q.to ? { $lt: zonedDayStart(addDays(q.to, 1), cal.tz) } : {}),
    };
  }
  if (q.sample === "only") match.isSample = true;
  if (q.sample === "exclude") match.isSample = { $ne: true };

  const after: Record<string, unknown> = {};
  if (q.plan) after["sub.planId"] = q.plan;
  if (q.status) after.accountStatus = q.status;

  const dir = q.dir === "asc" ? 1 : -1;
  const sortKey = { name: "name", createdAt: "createdAt", status: "accountStatus", plan: "sub.planName", usage: "usage.callMinutes" }[q.sort];
  const usage = usageLookup(cal.monthStart, cal.monthEnd);
  const sortByUsage = q.sort === "usage";

  const pipeline: PipelineStage[] = [
    { $match: match },
    { $lookup: { from: "subscriptions", localField: "_id", foreignField: "organizationId", as: "sub", pipeline: [{ $project: { planId: 1, planName: 1, status: 1 } }] } },
    { $addFields: { sub: { $first: "$sub" } } },
    { $addFields: { accountStatus: ACCOUNT_STATUS_EXPR } },
    ...(Object.keys(after).length ? [{ $match: after } as PipelineStage] : []),
    ...(sortByUsage ? usage : []),
    {
      $facet: {
        rows: [{ $sort: { [sortKey]: dir, _id: dir } }, { $skip: skipFor(q.page) }, { $limit: PAGE_SIZE }, ...(sortByUsage ? [] : usage), ...contactLookup] as PipelineStage.FacetPipelineStage[],
        total: [{ $count: "n" }],
      },
    },
  ];
  const [result] = await Organization.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[] }>(pipeline).collation({ locale: "en", strength: 2 });
  const rows: ClientRow[] = (result?.rows ?? []).map((r) => {
    const sub = r.sub as { planId?: string; planName?: string; status?: string } | undefined;
    const pc = (r.primaryContact ?? {}) as { name?: string | null; email?: string | null; phone?: string | null };
    const admin = r.adminContact as { name?: string; email?: string } | undefined;
    return {
      id: (r._id as ObjectId).toHexString(),
      name: r.name as string,
      slug: r.slug as string,
      isSample: Boolean(r.isSample),
      accountStatus: r.accountStatus as AccountStatus,
      industry: (r.industry as string | null) ?? null,
      createdAt: (r.createdAt as Date).toISOString(),
      contact: { name: pc.name ?? admin?.name ?? null, email: pc.email ?? admin?.email ?? null, phone: pc.phone ?? null },
      plan: { id: sub?.planId ?? null, name: sub?.planName ?? null, status: sub?.status ?? null },
      usage: (r.usage as { callMinutes: number; messages: number }) ?? { callMinutes: 0, messages: 0 },
    };
  });
  return { rows, total: result?.total[0]?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

// =============================================================================
// Create (transaction)
// =============================================================================

async function uniqueSlug(name: string, session: ClientSession | null): Promise<string> {
  const base = slugify(name);
  const taken = new Set(
    (await Organization.find({ slug: { $regex: `^${escapeRegex(base)}(-\\d+)?$` } }, { slug: 1 }).session(session).lean()).map((o) => o.slug),
  );
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${new ObjectId().toHexString().slice(-6)}`;
}

const DEFAULT_NOTIFICATIONS = { new_enquiry_email: true, missed_call_email: true, failed_message_alert: true, daily_summary_email: false };

export interface CreateClientResult {
  organizationId: string;
  slug: string;
  clientAdminUserId: string;
  subscriptionId: string;
  invitation: "sent" | "existing_account_notified" | "not_sent" | "failed";
}

/**
 * Creates an organization and its Client Admin in one transaction:
 * organization → user (or existing account) → membership → settings →
 * greeting defaults → subscription (from the selected plan) → history →
 * onboarding → invitation token → audit log. The Client Admin chooses their
 * own password from the invitation link in the client workspace; no password
 * is ever set by, shown to or returned to the Super Admin.
 */
export async function createClient(actor: Actor, input: CreateClientInput): Promise<CreateClientResult> {
  await connectDb();
  const outcome = await withTransaction(async (session) => {
    const plan = await loadActivePlan(toObjectId(input.planId), session);
    const now = new Date();

    // --- Client Admin account ---------------------------------------------------------
    const existing = await User.findOne({ email: input.contactEmail }).select("+passwordHash").session(session).lean();
    if (existing?.platformRole) throw conflict("That email belongs to a Super Admin. Use the client's own email address.");
    let userId: ObjectId;
    let inviteToken: string | null = null;
    if (existing) {
      userId = existing._id;
    } else {
      const [created] = await User.create(
        [{ email: input.contactEmail, passwordHash: unusablePasswordHash(), fullName: input.contactName, businessName: input.organizationName, emailVerifiedAt: null }],
        { session },
      );
      userId = created!._id;
    }
    const hasPassword = Boolean(existing && !existing.passwordHash.startsWith("!unset$"));

    // --- Organization ------------------------------------------------------------------
    const slug = await uniqueSlug(input.organizationName, session);
    const [org] = await Organization.create(
      [
        {
          name: input.organizationName,
          slug,
          isSample: false,
          status: "active",
          industry: input.industry,
          country: input.country,
          primaryContact: { name: input.contactName, email: input.contactEmail, phone: input.contactPhone },
          createdBy: actor.userId,
        },
      ],
      { session },
    );
    const orgId = org!._id;

    await OrganizationMember.create(
      [{ organizationId: orgId, userId, role: "client_admin", status: "invited", permissions: [], jobTitle: input.jobTitle, invitedBy: actor.userId, lastActiveAt: null }],
      { session },
    );

    await OrganizationSettings.create(
      [
        {
          organizationId: orgId,
          businessEmail: input.contactEmail,
          businessPhone: input.contactPhone,
          addressLine1: null,
          addressLine2: null,
          city: null,
          region: null,
          postalCode: null,
          country: input.country,
          website: null,
          timezone: input.timezone,
          workingDays: [1, 2, 3, 4, 5],
          openingTime: "09:00",
          closingTime: "17:00",
          defaultLanguage: "en",
          notificationPreferences: DEFAULT_NOTIFICATIONS,
          updatedBy: actor.userId,
          updatedAt: now,
        },
      ],
      { session },
    );

    await GreetingSettings.create(
      [
        {
          organizationId: orgId,
          businessGreeting: `Thank you for calling ${input.organizationName}.`,
          welcomeMessage: "If we miss your call, we'll follow up on WhatsApp where you agree to it.",
          language: "en-GB",
          voiceGender: "female",
          voiceStyle: "professional",
          speakingRate: 1,
          namePronunciation: input.organizationName,
          businessHoursGreeting: "Please hold while we connect you to the team.",
          afterHoursGreeting: "We're closed right now. Please leave your details and we'll get back to you.",
          holidayGreeting: "We're closed for the holiday. We'll be back soon.",
          fallbackMessage: "Sorry, we couldn't connect your call. We'll get back to you as soon as we can.",
          updatedBy: actor.userId,
          updatedAt: now,
        },
      ],
      { session },
    );

    const trial = input.startTrial && plan.trialDays > 0;
    const { subscriptionId } = await assignPlan(actor, orgId, { plan, billingInterval: input.billingInterval, status: trial ? "trialing" : "active", reason: "Initial plan at client creation" }, session);

    await ClientOnboarding.create(
      [
        {
          organizationId: orgId,
          steps: ONBOARDING_STEPS.map((s) => ({ key: s.key, completed: s.key === "account_created", completedAt: s.key === "account_created" ? now : null, completedBy: s.key === "account_created" ? actor.userId : null })),
          status: "in_progress",
        },
      ],
      { session },
    );

    if (input.sendInvite && !hasPassword) {
      inviteToken = generateToken();
      await WorkspaceAuthToken.updateMany({ userId, purpose: "invite", usedAt: null }, { $set: { usedAt: now } }, { session: session ?? undefined });
      await WorkspaceAuthToken.create([{ tokenHash: hashToken(inviteToken), userId, purpose: "invite", createdAt: now, expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000), usedAt: null }], { session });
    }

    await recordAudit(
      actor,
      {
        action: "client.created",
        entityType: "organizations",
        entityId: orgId,
        organizationId: orgId,
        summary: `Client created: ${input.organizationName} on the ${plan.name} plan${trial ? " (trial)" : ""}`,
        details: { slug, plan: plan.code, billingInterval: input.billingInterval, clientAdminEmail: input.contactEmail, existingAccount: Boolean(existing) },
      },
      session,
    );
    return { orgId, slug, userId, subscriptionId, inviteToken, hasPassword };
  });

  // Email after commit: never send an invitation for data that was rolled back.
  let invitation: CreateClientResult["invitation"] = "not_sent";
  if (input.sendInvite) {
    try {
      if (outcome.inviteToken) {
        await sendEmail("client_invite", { email: input.contactEmail, name: input.contactName }, `${serverEnv.workspaceUrl}/update-password?token=${encodeURIComponent(outcome.inviteToken)}`, `${input.organizationName} has been set up on RingFlow.`);
        invitation = "sent";
      } else if (outcome.hasPassword) {
        await sendEmail("client_invite", { email: input.contactEmail, name: input.contactName }, `${serverEnv.workspaceUrl}/login`, `${input.organizationName} has been added to your existing RingFlow account. Sign in to accept.`);
        invitation = "existing_account_notified";
      }
    } catch (error) {
      console.error("[clients] invitation email failed:", error instanceof Error ? error.message : error);
      invitation = "failed";
    }
  }
  return {
    organizationId: outcome.orgId.toHexString(),
    slug: outcome.slug,
    clientAdminUserId: outcome.userId.toHexString(),
    subscriptionId: outcome.subscriptionId.toHexString(),
    invitation,
  };
}

// =============================================================================
// Update, status, onboarding, invitation
// =============================================================================

export async function updateClient(actor: Actor, orgId: ObjectId, input: UpdateClientInput) {
  const org = await findOrganization(orgId);
  const set: Record<string, unknown> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.industry !== undefined) set.industry = input.industry;
  if (input.country !== undefined) set.country = input.country;
  if (input.contactName !== undefined) set["primaryContact.name"] = input.contactName;
  if (input.contactEmail !== undefined) set["primaryContact.email"] = input.contactEmail;
  if (input.contactPhone !== undefined) set["primaryContact.phone"] = input.contactPhone;
  const pc = (org.primaryContact ?? {}) as Record<string, unknown>;
  const current: Record<string, unknown> = { name: org.name, industry: org.industry ?? null, country: org.country ?? null, "primaryContact.name": pc.name ?? null, "primaryContact.email": pc.email ?? null, "primaryContact.phone": pc.phone ?? null };
  const changed = Object.keys(set).filter((k) => current[k] !== set[k]);
  if (!changed.length) return { changed: [] };
  await Organization.updateOne({ _id: orgId }, { $set: set });
  await recordAudit(actor, { action: "client.updated", entityType: "organizations", entityId: orgId, organizationId: orgId, summary: `Client details updated: ${changed.join(", ")}`, details: { changed, before: Object.fromEntries(changed.map((k) => [k, current[k]])), after: Object.fromEntries(changed.map((k) => [k, set[k]])) } });
  return { changed };
}

/**
 * Activates or suspends a client. A suspended organization disappears from its
 * members' client workspace (Phase 1 checks `status`), and the Super Admin
 * membership middleware refuses it.
 */
export async function setClientStatus(actor: Actor, orgId: ObjectId, action: "activate" | "suspend", reason: string | null) {
  const org = await findOrganization(orgId);
  const target = action === "suspend" ? "suspended" : "active";
  if ((org.status ?? "active") === target) throw conflict(`This client is already ${target}.`);
  const now = new Date();
  await Organization.updateOne({ _id: orgId }, { $set: { status: target, statusReason: reason, statusChangedAt: now, statusChangedBy: actor.userId } });
  await recordAudit(actor, {
    action: action === "suspend" ? "client.suspended" : "client.activated",
    entityType: "organizations",
    entityId: orgId,
    organizationId: orgId,
    summary: action === "suspend" ? `Client suspended${reason ? `: ${reason}` : ""}` : `Client activated${reason ? `: ${reason}` : ""}`,
    details: { from: org.status ?? "active", to: target, reason },
  });
  return { status: target };
}

function onboardingStatus(steps: { completed: boolean }[]) {
  const done = steps.filter((s) => s.completed).length;
  return done === 0 ? "not_started" : done === steps.length ? "completed" : "in_progress";
}

export async function updateOnboardingStep(actor: Actor, orgId: ObjectId, step: OnboardingStepKey, completed: boolean) {
  await findOrganization(orgId);
  const existing = await ClientOnboarding.findOne({ organizationId: orgId }).lean();
  const steps = ONBOARDING_STEPS.map((s) => {
    const prev = existing?.steps.find((x) => x.key === s.key);
    const value = s.key === step ? completed : Boolean(prev?.completed);
    const changed = s.key === step && Boolean(prev?.completed) !== completed;
    return {
      key: s.key,
      completed: value,
      completedAt: value ? (changed ? new Date() : (prev?.completedAt ?? new Date())) : null,
      completedBy: value ? (changed ? actor.userId : (prev?.completedBy ?? actor.userId)) : null,
    };
  });
  await ClientOnboarding.updateOne({ organizationId: orgId }, { $set: { steps, status: onboardingStatus(steps) } }, { upsert: true });
  const label = ONBOARDING_STEPS.find((s) => s.key === step)!.label;
  await recordAudit(actor, { action: "client.onboarding_updated", entityType: "client_onboarding", organizationId: orgId, summary: `Onboarding: "${label}" marked ${completed ? "complete" : "incomplete"}` });
  return { status: onboardingStatus(steps) };
}

/** Re-sends the Client Admin invitation (new single-use link; earlier links stop working). */
export async function resendClientInvite(actor: Actor, orgId: ObjectId) {
  const org = await findOrganization(orgId);
  const member = await OrganizationMember.findOne({ organizationId: orgId, role: "client_admin", status: "invited" }).sort({ createdAt: 1 }).lean();
  if (!member) throw conflict("There's no pending Client Admin invitation for this client.");
  const user = await User.findById(member.userId).select("+passwordHash").lean();
  if (!user) throw notFound("Client Admin account");
  const now = new Date();
  let link = `${serverEnv.workspaceUrl}/login`;
  if (user.passwordHash.startsWith("!unset$")) {
    const token = generateToken();
    await WorkspaceAuthToken.updateMany({ userId: user._id, purpose: "invite", usedAt: null }, { $set: { usedAt: now } });
    await WorkspaceAuthToken.create({ tokenHash: hashToken(token), userId: user._id, purpose: "invite", createdAt: now, expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000), usedAt: null });
    link = `${serverEnv.workspaceUrl}/update-password?token=${encodeURIComponent(token)}`;
  }
  await sendEmail("client_invite", { email: user.email, name: user.fullName }, link, `${org.name} is waiting for you on RingFlow.`);
  await recordAudit(actor, { action: "client.invite_resent", entityType: "organization_members", entityId: member._id, organizationId: orgId, summary: `Client Admin invitation re-sent to ${user.email}` });
  return { sentTo: user.email };
}

// =============================================================================
// Details
// =============================================================================

/** Integration status without any configuration values: secrets never leave the server (they aren't even read). */
const PROVIDER_PROJECTION = { provider: 1, displayName: 1, status: 1, configComplete: 1, health: 1, isDemo: 1, lastCheckedAt: 1, businessDisplayName: 1, senderNumber: 1, createdAt: 1 } as const;

export async function getClientDetail(orgId: ObjectId) {
  const org = await findOrganization(orgId);
  const cal = await calendar();
  const since30 = new Date(Date.now() - 30 * 86_400_000);

  const [members, settings, subscription, phoneNumbers, callProviders, whatsappProviders, invoices, payments, tickets, onboarding, activity, callStats, messageStats, usageMonth] = await Promise.all([
    OrganizationMember.find({ organizationId: orgId }).sort({ role: 1, createdAt: 1 }).lean(),
    OrganizationSettings.findOne({ organizationId: orgId }).lean(),
    Subscription.findOne({ organizationId: orgId }).lean(),
    PhoneNumber.find({ organizationId: orgId }).sort({ isPrimary: -1, createdAt: 1 }).lean(),
    CallProviderAccount.find({ organizationId: orgId }, PROVIDER_PROJECTION).lean(),
    WhatsappProviderAccount.find({ organizationId: orgId }, PROVIDER_PROJECTION).lean(),
    Invoice.find({ organizationId: orgId }).sort({ issuedAt: -1 }).limit(12).lean(),
    Payment.find({ organizationId: orgId }).sort({ paidAt: -1 }).limit(12).lean(),
    SupportTicket.find({ organizationId: orgId }).sort({ updatedAt: -1 }).limit(10).lean(),
    ClientOnboarding.findOne({ organizationId: orgId }).lean(),
    AuditLog.find({ organizationId: orgId }).sort({ createdAt: -1 }).limit(15).lean(),
    Call.aggregate<{ _id: string; n: number; seconds: number }>([{ $match: { organizationId: orgId, startedAt: { $gte: since30 } } }, { $group: { _id: "$status", n: { $sum: 1 }, seconds: { $sum: "$durationSeconds" } } }]),
    WhatsappMessage.aggregate<{ _id: string; n: number }>([{ $match: { organizationId: orgId, direction: "outbound", createdAt: { $gte: since30 } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    UsageRecord.aggregate<{ _id: string; total: number }>([{ $match: { organizationId: orgId, recordedFor: { $gte: cal.monthStart, $lte: cal.monthEnd } } }, { $group: { _id: "$metric", total: { $sum: "$quantity" } } }]),
  ]);

  const users = await userDirectory([...members.map((m) => m.userId), ...activity.map((a) => a.actorId)]);
  const paidByInvoice = new Map<string, number>();
  const invoicePayments = await Payment.aggregate<{ _id: ObjectId; paid: number }>([{ $match: { organizationId: orgId, status: "succeeded", invoiceId: { $ne: null } } }, { $group: { _id: "$invoiceId", paid: { $sum: "$amount" } } }]);
  for (const p of invoicePayments) paidByInvoice.set(p._id.toHexString(), p.paid);
  const outstanding = invoices.filter((i) => i.status === "open").reduce((sum, i) => sum + Math.max(0, i.amount - (paidByInvoice.get(i._id.toHexString()) ?? 0)), 0);

  const calls = Object.fromEntries(callStats.map((c) => [c._id, c.n])) as Record<string, number>;
  const msgs = Object.fromEntries(messageStats.map((m) => [m._id, m.n])) as Record<string, number>;
  const usage = Object.fromEntries(usageMonth.map((u) => [u._id, u.total])) as Record<string, number>;
  const steps = ONBOARDING_STEPS.map((s) => {
    const stored = onboarding?.steps.find((x) => x.key === s.key);
    return { key: s.key, label: s.label, completed: Boolean(stored?.completed), completedAt: stored?.completedAt?.toISOString() ?? null };
  });
  const clientAdmin = members.find((m) => m.role === "client_admin");

  return {
    organization: { ...serialize<Record<string, unknown>>(org), status: org.status ?? "active" },
    timezone: settings?.timezone ?? cal.tz,
    clientAdmin: clientAdmin
      ? { userId: clientAdmin.userId.toHexString(), status: clientAdmin.status, jobTitle: clientAdmin.jobTitle ?? null, ...(users.get(clientAdmin.userId.toHexString()) ?? { fullName: "Unknown", email: "" }) }
      : null,
    members: members.map((m) => ({
      id: m._id.toHexString(),
      userId: m.userId.toHexString(),
      role: m.role,
      status: m.status,
      jobTitle: m.jobTitle ?? null,
      permissions: m.permissions,
      lastActiveAt: m.lastActiveAt?.toISOString() ?? null,
      ...(users.get(m.userId.toHexString()) ?? { fullName: "Unknown", email: "" }),
    })),
    settings: settings ? serialize<Record<string, unknown>>(settings) : null,
    subscription: subscription ? serialize<Record<string, unknown>>(subscription) : null,
    phoneNumbers: phoneNumbers.map((p) => serialize<Record<string, unknown>>(p)),
    callProviders: callProviders.map((p) => serialize<Record<string, unknown>>(p)),
    whatsappProviders: whatsappProviders.map((p) => serialize<Record<string, unknown>>(p)),
    invoices: invoices.map((i) => ({ ...serialize<Record<string, unknown>>(i), paid: paidByInvoice.get(i._id.toHexString()) ?? 0 })),
    payments: payments.map((p) => serialize<Record<string, unknown>>(p)),
    outstanding,
    tickets: tickets.map((t) => serialize<Record<string, unknown>>(t)),
    onboarding: { status: onboarding?.status ?? "not_started", steps },
    activity: activity.map((a) => ({ ...serialize<Record<string, unknown>>(a), actorName: a.actorId ? (users.get(a.actorId.toHexString())?.fullName ?? "Unknown user") : "System" })),
    usage30d: {
      calls: Object.values(calls).reduce((a, b) => a + b, 0),
      answered: calls.answered ?? 0,
      missed: calls.missed ?? 0,
      durationSeconds: callStats.reduce((a, c) => a + c.seconds, 0),
      messagesSent: Object.values(msgs).reduce((a, b) => a + b, 0),
      delivered: msgs.delivered ?? 0,
      failed: msgs.failed ?? 0,
    },
    usageMonth: { callMinutes: usage.call_minutes ?? 0, messages: usage.whatsapp_messages ?? 0, monthStart: cal.monthStart },
  };
}
export type ClientDetail = Awaited<ReturnType<typeof getClientDetail>>;
