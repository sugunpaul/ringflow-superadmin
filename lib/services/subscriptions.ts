import "server-only";

import type { ClientSession, PipelineStage } from "mongoose";
import { conflict, notFound, unprocessable } from "@/lib/api/errors";
import { connectDb, withTransaction } from "@/lib/db/connection";
import { serialize, toObjectId, type ObjectId } from "@/lib/db/ids";
import { Subscription, SubscriptionHistory, SubscriptionPlan } from "@/lib/db/models";
import { addDays } from "@/lib/dates";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { calendar, findOrganization, shiftMonths, skipFor, userDirectory, type Page } from "@/lib/services/common";
import { escapeRegex } from "@/lib/validation/common";
import type { ListSubscriptionsQuery, SubscriptionAction } from "@/lib/validation/billing";
import type { ChangeSubscriptionInput } from "@/lib/validation/clients";
import { PAGE_SIZE, type BillingInterval, type SubscriptionChangeType, type SubscriptionStatus } from "@/lib/constants";

type PlanDoc = NonNullable<Awaited<ReturnType<typeof loadActivePlan>>>;

export async function loadActivePlan(planId: ObjectId, session: ClientSession | null = null) {
  const plan = await SubscriptionPlan.findById(planId).session(session).lean();
  if (!plan) throw notFound("Plan");
  if (!plan.isActive) throw unprocessable("That plan is no longer available. Choose an active plan.");
  return plan;
}

const monthly = (price: number | null | undefined, interval: string | null | undefined) => (price ?? 0) / (interval === "year" ? 12 : 1);

function snapshot(s: { planId?: string | null; planName?: string | null; status?: string | null; billingInterval?: string | null; priceAmount?: number | null; currency?: string | null } | null) {
  return s ? { planId: s.planId ?? null, planName: s.planName ?? null, status: s.status ?? null, billingInterval: s.billingInterval ?? null, priceAmount: s.priceAmount ?? null, currency: s.currency ?? null } : null;
}

function classify(before: ReturnType<typeof snapshot>, after: NonNullable<ReturnType<typeof snapshot>>): SubscriptionChangeType {
  if (!before) return "created";
  if (before.planId === after.planId) return before.billingInterval !== after.billingInterval ? "interval_change" : "plan_change";
  const a = monthly(before.priceAmount, before.billingInterval);
  const b = monthly(after.priceAmount, after.billingInterval);
  return b > a ? "upgrade" : b < a ? "downgrade" : "plan_change";
}

/**
 * Assigns a plan to an organization: creates or replaces its subscription
 * terms from the plan (validated server-side: the plan must exist and be
 * active), starts a new billing period, and writes subscription history and
 * the audit log. Runs inside the caller's transaction when one is given.
 */
export async function assignPlan(
  actor: Actor,
  orgId: ObjectId,
  input: { plan: PlanDoc; billingInterval: BillingInterval; status: "trialing" | "active"; trialDays?: number; reason?: string | null; isSample?: boolean },
  session: ClientSession | null,
): Promise<{ subscriptionId: ObjectId; changeType: SubscriptionChangeType }> {
  const { today } = await calendar();
  const { plan } = input;
  const trialDays = input.status === "trialing" ? (input.trialDays ?? plan.trialDays ?? 14) : 0;
  if (input.status === "trialing" && trialDays < 1) throw unprocessable("A trial needs at least 1 day.");
  const periodEnd = input.status === "trialing" ? addDays(today, trialDays) : shiftMonths(today, input.billingInterval === "year" ? 12 : 1);
  const priceAmount = input.billingInterval === "year" ? plan.yearlyPrice : plan.monthlyPrice;

  const terms = {
    planId: plan.code,
    planRef: plan._id,
    planName: plan.name,
    status: input.status as SubscriptionStatus,
    billingInterval: input.billingInterval,
    priceAmount,
    currency: plan.currency,
    callMinutesAllowance: plan.includedCallMinutes,
    whatsappMessageAllowance: plan.whatsappMessageLimit,
    teamMemberLimit: plan.teamMemberLimit,
    phoneNumberLimit: plan.phoneNumberLimit,
    features: plan.features,
    currentPeriodStart: today,
    currentPeriodEnd: periodEnd,
    trialEndsAt: input.status === "trialing" ? periodEnd : null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
  };

  const before = await Subscription.findOne({ organizationId: orgId }).session(session).lean();
  const after = snapshot(terms)!;
  const changeType = classify(snapshot(before), after);
  const sub = await Subscription.findOneAndUpdate(
    { organizationId: orgId },
    { $set: terms, $setOnInsert: { organizationId: orgId, isSample: input.isSample ?? false } },
    { upsert: true, returnDocument: "after", session },
  ).lean();
  if (!sub) throw new Error("Subscription upsert returned nothing");

  await SubscriptionHistory.create(
    [{ organizationId: orgId, subscriptionId: sub._id, changeType, from: snapshot(before), to: after, reason: input.reason ?? null, changedBy: actor.userId, effectiveAt: new Date() }],
    { session },
  );
  await recordAudit(
    actor,
    {
      action: `subscription.${changeType}`,
      entityType: "subscriptions",
      entityId: sub._id,
      organizationId: orgId,
      summary: before ? `Subscription changed from ${before.planName} to ${plan.name} (${input.billingInterval}ly)` : `Subscription created: ${plan.name} (${input.status === "trialing" ? `${trialDays}-day trial` : `${input.billingInterval}ly`})`,
      details: { from: snapshot(before), to: after, reason: input.reason ?? null },
    },
    session,
  );
  return { subscriptionId: sub._id, changeType };
}

/** Super Admin plan change for a client (upgrade, downgrade, interval change, or first assignment). */
export async function changeClientSubscription(actor: Actor, orgId: ObjectId, input: ChangeSubscriptionInput) {
  const org = await findOrganization(orgId);
  return withTransaction(async (session) => {
    const plan = await loadActivePlan(toObjectId(input.planId), session);
    return assignPlan(actor, org._id, { plan, billingInterval: input.billingInterval, status: input.status, trialDays: input.trialDays, reason: input.reason }, session);
  });
}

/** Trial management, renewals, cancellation scheduling and status changes. */
export async function applySubscriptionAction(actor: Actor, subscriptionId: ObjectId, action: SubscriptionAction) {
  await connectDb();
  return withTransaction(async (session) => {
    const sub = await Subscription.findById(subscriptionId).session(session).lean();
    if (!sub) throw notFound("Subscription");
    const { today } = await calendar();
    const set: Record<string, unknown> = {};
    let changeType: SubscriptionChangeType;
    let summary: string;

    switch (action.action) {
      case "extend_trial": {
        if (sub.status !== "trialing") throw conflict("Only a subscription in trial can have its trial extended.");
        const base = (sub.trialEndsAt ?? sub.currentPeriodEnd) > today ? (sub.trialEndsAt ?? sub.currentPeriodEnd) : today;
        set.trialEndsAt = addDays(base, action.days);
        set.currentPeriodEnd = set.trialEndsAt;
        changeType = "trial_extended";
        summary = `Trial extended by ${action.days} day${action.days === 1 ? "" : "s"} to ${String(set.trialEndsAt)}`;
        break;
      }
      case "end_trial": {
        if (sub.status !== "trialing") throw conflict("This subscription isn't in trial.");
        Object.assign(set, { status: "active", trialEndsAt: null, currentPeriodStart: today, currentPeriodEnd: shiftMonths(today, sub.billingInterval === "year" ? 12 : 1) });
        changeType = "status_change";
        summary = "Trial ended; subscription is now active";
        break;
      }
      case "renew": {
        if (sub.status === "canceled") throw conflict("A canceled subscription can't be renewed. Assign a plan instead.");
        if (sub.status === "trialing") throw conflict("End the trial before renewing.");
        const start = sub.currentPeriodEnd;
        Object.assign(set, { currentPeriodStart: start, currentPeriodEnd: shiftMonths(start, sub.billingInterval === "year" ? 12 : 1), status: "active", cancelAtPeriodEnd: false });
        changeType = "renewed";
        summary = `Renewed for the period ${start} to ${String(set.currentPeriodEnd)}`;
        break;
      }
      case "cancel_at_period_end": {
        if (sub.status === "canceled") throw conflict("This subscription is already canceled.");
        set.cancelAtPeriodEnd = action.value;
        changeType = action.value ? "cancel_scheduled" : "cancel_unscheduled";
        summary = action.value ? `Cancellation scheduled for ${sub.currentPeriodEnd}` : "Scheduled cancellation removed";
        break;
      }
      case "set_status": {
        if (action.status === sub.status) throw conflict(`The subscription is already ${action.status.replace("_", " ")}.`);
        if (action.status === "trialing") throw unprocessable("Start a trial by assigning a plan with a trial instead.");
        Object.assign(set, { status: action.status, ...(action.status === "canceled" ? { canceledAt: new Date(), cancelAtPeriodEnd: false } : { canceledAt: null }) });
        changeType = "status_change";
        summary = `Status changed from ${sub.status} to ${action.status}`;
        break;
      }
    }

    const updated = await Subscription.findByIdAndUpdate(sub._id, { $set: set }, { returnDocument: "after", session }).lean();
    await SubscriptionHistory.create(
      [{ organizationId: sub.organizationId, subscriptionId: sub._id, changeType, from: snapshot(sub), to: snapshot(updated)!, reason: action.reason ?? null, changedBy: actor.userId, effectiveAt: new Date() }],
      { session },
    );
    await recordAudit(actor, { action: `subscription.${changeType}`, entityType: "subscriptions", entityId: sub._id, organizationId: sub.organizationId, summary, details: { reason: action.reason ?? null, changes: set } }, session);
    return serialize(updated);
  });
}

export interface SubscriptionListRow {
  id: string;
  organizationId: string;
  organizationName: string;
  orgStatus: string;
  isSample: boolean;
  planId: string;
  planName: string;
  status: string;
  billingInterval: string;
  priceAmount: number | null;
  currency: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
}

export async function listSubscriptions(q: ListSubscriptionsQuery): Promise<Page<SubscriptionListRow> & { summary: { status: string; count: number }[] }> {
  await connectDb();
  const { today } = await calendar();
  const match: Record<string, unknown> = {};
  if (q.status) match.status = q.status;
  if (q.plan) match.planId = q.plan;
  if (q.interval) match.billingInterval = q.interval;
  if (q.renewal === "7d") match.currentPeriodEnd = { $gte: today, $lte: addDays(today, 7) };
  if (q.renewal === "30d") match.currentPeriodEnd = { $gte: today, $lte: addDays(today, 30) };
  if (q.renewal === "overdue") Object.assign(match, { currentPeriodEnd: { $lt: today }, status: { $in: ["active", "past_due", "trialing"] } });

  const pipeline: PipelineStage[] = [
    { $match: match },
    { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1, status: 1, isSample: 1 } }] } },
    { $unwind: "$org" },
    ...(q.q ? [{ $match: { "org.name": { $regex: escapeRegex(q.q), $options: "i" } } } as PipelineStage] : []),
    {
      $facet: {
        rows: [{ $sort: { currentPeriodEnd: 1, _id: 1 } }, { $skip: skipFor(q.page) }, { $limit: PAGE_SIZE }],
        total: [{ $count: "n" }],
      },
    },
  ];
  const [result] = await Subscription.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[] }>(pipeline);
  const summary = await Subscription.aggregate<{ _id: string; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  const rows = (result?.rows ?? []).map((r) => {
    const org = r.org as { _id: ObjectId; name: string; status?: string; isSample?: boolean };
    const s = serialize<Record<string, unknown>>({ ...r, org: undefined });
    return {
      ...(s as unknown as SubscriptionListRow),
      organizationId: org._id.toHexString(),
      organizationName: org.name,
      orgStatus: org.status ?? "active",
      isSample: Boolean(org.isSample || r.isSample),
    };
  });
  return { rows, total: result?.total[0]?.n ?? 0, page: q.page, pageSize: PAGE_SIZE, summary: summary.map((s) => ({ status: s._id, count: s.count })) };
}

export async function getSubscriptionDetail(id: ObjectId) {
  await connectDb();
  const sub = await Subscription.findById(id).lean();
  if (!sub) throw notFound("Subscription");
  const [org, history] = await Promise.all([findOrganization(sub.organizationId), SubscriptionHistory.find({ subscriptionId: id }).sort({ createdAt: -1 }).limit(100).lean()]);
  const users = await userDirectory(history.map((h) => h.changedBy));
  return {
    subscription: serialize<Record<string, unknown>>(sub),
    organization: { id: org._id.toHexString(), name: org.name, status: org.status ?? "active", isSample: Boolean(org.isSample) },
    history: history.map((h) => ({ ...serialize<Record<string, unknown>>(h), changedByName: h.changedBy ? (users.get(h.changedBy.toHexString())?.fullName ?? "Super Admin") : "System" })),
  };
}
