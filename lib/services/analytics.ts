import "server-only";

import type { PipelineStage } from "mongoose";
import { connectDb } from "@/lib/db/connection";
import { toObjectId, type ObjectId } from "@/lib/db/ids";
import { AuditLog, Call, Invoice, Lead, Organization, Payment, PlatformAuditLog, Subscription, SupportTicket, UsageRecord, WhatsappMessage } from "@/lib/db/models";
import { addDays } from "@/lib/dates";
import { rangeFrom, userDirectory } from "@/lib/services/common";
import type { RangeQuery } from "@/lib/validation/misc";

/**
 * Dashboard and usage analytics. Every number comes from an aggregation over
 * the live collections; nothing is hardcoded or cached. Counting rules that
 * keep figures from double counting:
 * - calls and messages are counted once per document (one document per call
 *   or message), filtered by their own timestamp;
 * - usage_records are first collapsed per billable source (sourceType +
 *   sourceId), so a duplicated usage event is counted once;
 * - revenue counts succeeded payments only; outstanding = open invoices minus
 *   their succeeded payments.
 */

export type Granularity = "day" | "month";

export interface Bucketed {
  key: string; // YYYY-MM-DD (day) or YYYY-MM-01 (month)
  values: Record<string, number>;
}

interface Scope {
  from: Date;
  to: Date;
  fromYmd: string;
  toYmd: string;
  tz: string;
  label: string;
  granularity: Granularity;
  /** Organizations excluded from every metric (sample organizations when "exclude sample data" is on). */
  excludedOrgIds: ObjectId[];
  orgId?: ObjectId;
}

async function scopeFor(q: RangeQuery, fallback: "30d" | "12m" = "30d"): Promise<Scope> {
  await connectDb();
  const range = await rangeFrom(q, fallback);
  const days = Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000);
  const excludedOrgIds = q.sample === "exclude" ? (await Organization.find({ isSample: true }, { _id: 1 }).lean()).map((o) => o._id) : [];
  return {
    from: range.from,
    to: range.to,
    fromYmd: range.fromYmd,
    toYmd: range.toYmd,
    tz: range.tz,
    label: range.label,
    granularity: days > 62 ? "month" : "day",
    excludedOrgIds,
    orgId: q.org ? toObjectId(q.org) : undefined,
  };
}

/** organizationId filter honouring the org filter and sample exclusion. */
function orgFilter(s: Scope, field = "organizationId"): Record<string, unknown> {
  if (s.orgId) return { [field]: s.orgId };
  return s.excludedOrgIds.length ? { [field]: { $nin: s.excludedOrgIds } } : {};
}

function bucketExpr(s: Scope, field: string) {
  return { $dateToString: { format: s.granularity === "day" ? "%Y-%m-%d" : "%Y-%m-01", date: `$${field}`, timezone: s.tz } };
}

/** Every bucket key in the range, so charts show empty days/months as zero. */
export function bucketKeys(s: Pick<Scope, "fromYmd" | "toYmd" | "granularity">): string[] {
  const keys: string[] = [];
  if (s.granularity === "day") {
    for (let d = s.fromYmd; d <= s.toYmd && keys.length < 400; d = addDays(d, 1)) keys.push(d);
  } else {
    let [y, m] = s.fromYmd.split("-").map(Number) as [number, number];
    const end = s.toYmd.slice(0, 7);
    while (keys.length < 60) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      keys.push(`${key}-01`);
      if (key >= end) break;
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return keys;
}

function fill(keys: string[], rows: { _id: string; [k: string]: unknown }[], fields: string[]): Bucketed[] {
  const byKey = new Map(rows.map((r) => [r._id, r]));
  return keys.map((key) => ({ key, values: Object.fromEntries(fields.map((f) => [f, Number(byKey.get(key)?.[f] ?? 0)])) }));
}

// =============================================================================
// Dashboard
// =============================================================================

export async function getDashboard(q: RangeQuery) {
  const s = await scopeFor(q);
  const inRange = (field: string) => ({ [field]: { $gte: s.from, $lt: s.to } });
  const orgs = orgFilter(s);
  const orgsById = orgFilter(s, "_id");
  const keys = bucketKeys(s);
  const now = new Date();

  const [orgFacet, callCount, messageFacet, mrr, outstanding, newLeads, subStatus, revenue, growth, usageSeries, distribution, topOrgs, recentOrgs, recentPayments, recentActivity, pendingTickets, ticketCounts] =
    await Promise.all([
      Organization.aggregate<{ total: { n: number }[]; byStatus: { _id: string; n: number }[]; before: { n: number }[] }>([
        { $match: orgsById },
        { $lookup: { from: "subscriptions", localField: "_id", foreignField: "organizationId", as: "sub", pipeline: [{ $project: { status: 1 } }] } },
        { $addFields: { accountStatus: { $cond: [{ $eq: ["$status", "suspended"] }, "suspended", { $cond: [{ $eq: [{ $first: "$sub.status" }, "trialing"] }, "trial", "active"] }] } } },
        {
          $facet: {
            total: [{ $count: "n" }],
            byStatus: [{ $group: { _id: "$accountStatus", n: { $sum: 1 } } }],
            before: [{ $match: { createdAt: { $lt: s.from } } }, { $count: "n" }],
          },
        },
      ]),
      Call.countDocuments({ ...orgs, ...inRange("startedAt") }),
      WhatsappMessage.aggregate<{ _id: string; n: number }>([{ $match: { ...orgs, direction: "outbound", ...inRange("createdAt") } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Subscription.aggregate<{ _id: string; total: number; n: number }>([
        { $match: { ...orgs, status: { $in: ["active", "past_due"] } } },
        { $group: { _id: "$currency", total: { $sum: { $cond: [{ $eq: ["$billingInterval", "year"] }, { $divide: [{ $ifNull: ["$priceAmount", 0] }, 12] }, { $ifNull: ["$priceAmount", 0] }] } }, n: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]),
      Invoice.aggregate<{ _id: string; total: number; n: number; overdue: number }>([
        { $match: { ...orgs, status: "open" } },
        { $lookup: { from: "payments", localField: "_id", foreignField: "invoiceId", as: "paid", pipeline: [{ $match: { status: "succeeded" } }, { $group: { _id: null, sum: { $sum: "$amount" } } }] } },
        { $addFields: { due: { $max: [0, { $subtract: ["$amount", { $ifNull: [{ $first: "$paid.sum" }, 0] }] }] } } },
        { $group: { _id: "$currency", total: { $sum: "$due" }, n: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ["$dueAt", null] }, { $lt: ["$dueAt", now] }] }, 1, 0] } } } },
        { $sort: { total: -1 } },
      ]),
      Lead.countDocuments(inRange("createdAt")),
      Subscription.aggregate<{ _id: string; n: number }>([{ $match: orgs }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Payment.aggregate<{ _id: { b: string; c: string }; total: number }>([
        { $match: { ...orgs, status: "succeeded", ...inRange("paidAt") } },
        { $group: { _id: { b: bucketExpr(s, "paidAt"), c: "$currency" }, total: { $sum: "$amount" } } },
      ]),
      Organization.aggregate<{ _id: string; n: number }>([{ $match: { ...orgsById, ...inRange("createdAt") } }, { $group: { _id: bucketExpr(s, "createdAt"), n: { $sum: 1 } } }]),
      Promise.all([
        Call.aggregate<{ _id: string; calls: number }>([{ $match: { ...orgs, ...inRange("startedAt") } }, { $group: { _id: bucketExpr(s, "startedAt"), calls: { $sum: 1 } } }]),
        WhatsappMessage.aggregate<{ _id: string; messages: number }>([{ $match: { ...orgs, direction: "outbound", ...inRange("createdAt") } }, { $group: { _id: bucketExpr(s, "createdAt"), messages: { $sum: 1 } } }]),
      ]),
      Subscription.aggregate<{ _id: string; n: number; planId: string }>([
        { $match: { ...orgs, status: { $ne: "canceled" } } },
        { $group: { _id: "$planName", n: { $sum: 1 }, planId: { $first: "$planId" } } },
        { $sort: { n: -1 } },
      ]),
      Call.aggregate<{ _id: ObjectId; calls: number; answered: number; missed: number; seconds: number }>([
        { $match: { ...orgs, ...inRange("startedAt") } },
        { $group: { _id: "$organizationId", calls: { $sum: 1 }, answered: { $sum: { $cond: [{ $eq: ["$status", "answered"] }, 1, 0] } }, missed: { $sum: { $cond: [{ $eq: ["$status", "missed"] }, 1, 0] } }, seconds: { $sum: "$durationSeconds" } } },
        { $sort: { calls: -1 } },
        { $limit: 5 },
        { $lookup: { from: "organizations", localField: "_id", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1, isSample: 1 } }] } },
      ]),
      Organization.find(orgsById, { name: 1, slug: 1, isSample: 1, createdAt: 1, status: 1, industry: 1 }).sort({ createdAt: -1 }).limit(5).lean(),
      Payment.aggregate([
        { $match: orgs },
        { $sort: { paidAt: -1 } },
        { $limit: 5 },
        { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1 } }] } },
      ]),
      recentActivityFeed(8, s.excludedOrgIds),
      SupportTicket.aggregate([
        { $match: { ...orgs, status: { $in: ["open", "in_progress"] } } },
        { $addFields: { weight: { $indexOfArray: [["urgent", "high", "normal", "low"], "$priority"] } } },
        { $sort: { weight: 1, updatedAt: -1 } },
        { $limit: 5 },
        { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1 } }] } },
      ]),
      SupportTicket.aggregate<{ _id: string; n: number }>([{ $match: { ...orgs, status: { $in: ["open", "in_progress", "awaiting_customer"] } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);

  const facet = orgFacet[0];
  const byStatus = Object.fromEntries((facet?.byStatus ?? []).map((r) => [r._id, r.n])) as Record<string, number>;
  const msgs = Object.fromEntries(messageFacet.map((m) => [m._id, m.n])) as Record<string, number>;
  const subs = Object.fromEntries(subStatus.map((m) => [m._id, m.n])) as Record<string, number>;
  const currencies = [...new Set(revenue.map((r) => r._id.c))];
  const primaryCurrency = mrr[0]?._id ?? currencies[0] ?? "GBP";

  let running = facet?.before[0]?.n ?? 0;
  const growthByKey = new Map(growth.map((g) => [g._id, g.n]));
  const clientGrowth = keys.map((key) => {
    const added = growthByKey.get(key) ?? 0;
    running += added;
    return { key, values: { new: added, total: running } };
  });

  const [callSeries, messageSeries] = usageSeries;
  const callsByKey = new Map(callSeries.map((r) => [r._id, r.calls]));
  const msgsByKey = new Map(messageSeries.map((r) => [r._id, r.messages]));

  return {
    range: { label: s.label, from: s.fromYmd, to: s.toYmd, granularity: s.granularity, tz: s.tz, excludeSample: s.excludedOrgIds.length > 0 || q.sample === "exclude" },
    metrics: {
      totalOrganizations: facet?.total[0]?.n ?? 0,
      activeOrganizations: byStatus.active ?? 0,
      trialOrganizations: byStatus.trial ?? 0,
      suspendedOrganizations: byStatus.suspended ?? 0,
      totalCalls: callCount,
      totalMessages: Object.values(msgs).reduce((a, b) => a + b, 0),
      deliveredMessages: msgs.delivered ?? 0,
      failedMessages: msgs.failed ?? 0,
      mrr: mrr.map((m) => ({ currency: m._id, amount: Math.round(m.total * 100) / 100, subscriptions: m.n })),
      outstanding: outstanding.map((o) => ({ currency: o._id, amount: Math.round(o.total * 100) / 100, invoices: o.n, overdue: o.overdue })),
      newLeads,
      activeSubscriptions: subs.active ?? 0,
      trialingSubscriptions: subs.trialing ?? 0,
      pastDueSubscriptions: subs.past_due ?? 0,
      openTickets: ticketCounts.reduce((a, t) => a + (t._id === "awaiting_customer" ? 0 : t.n), 0),
    },
    charts: {
      revenue: {
        currency: primaryCurrency,
        otherCurrencies: currencies.filter((c) => c !== primaryCurrency),
        series: fill(keys, revenue.filter((r) => r._id.c === primaryCurrency).map((r) => ({ _id: r._id.b, revenue: r.total })), ["revenue"]),
      },
      clientGrowth,
      usage: keys.map((key) => ({ key, values: { calls: callsByKey.get(key) ?? 0, messages: msgsByKey.get(key) ?? 0 } })),
      subscriptionDistribution: distribution.map((d) => ({ label: d._id ?? "Unknown", value: d.n })),
    },
    topOrganizations: topOrgs.map((o) => ({
      id: o._id.toHexString(),
      name: (o as unknown as { org: { name: string }[] }).org[0]?.name ?? "Deleted organization",
      isSample: Boolean((o as unknown as { org: { isSample?: boolean }[] }).org[0]?.isSample),
      calls: o.calls,
      answered: o.answered,
      missed: o.missed,
      seconds: o.seconds,
    })),
    recentOrganizations: recentOrgs.map((o) => ({ id: o._id.toHexString(), name: o.name, isSample: Boolean(o.isSample), status: o.status ?? "active", industry: o.industry ?? null, createdAt: o.createdAt.toISOString() })),
    recentPayments: recentPayments.map((p) => ({
      id: String(p._id),
      organizationId: String(p.organizationId),
      organizationName: (p.org as { name: string }[])[0]?.name ?? "—",
      amount: p.amount as number,
      currency: p.currency as string,
      status: p.status as string,
      paidAt: (p.paidAt as Date).toISOString(),
      isSample: Boolean(p.isSample),
    })),
    recentActivity,
    pendingTickets: pendingTickets.map((t) => ({
      id: String(t._id),
      number: t.number as number,
      subject: t.subject as string,
      priority: t.priority as string,
      status: t.status as string,
      organizationName: (t.org as { name: string }[])[0]?.name ?? "—",
      updatedAt: (t.updatedAt as Date).toISOString(),
      isSample: Boolean(t.isSample),
    })),
  };
}
export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;

/** Latest administrative and client activity across both audit collections. */
export async function recentActivityFeed(limit: number, excludedOrgIds: ObjectId[] = []) {
  const rows = await AuditLog.aggregate([
    { $match: excludedOrgIds.length ? { organizationId: { $nin: excludedOrgIds } } : {} },
    { $sort: { createdAt: -1 } },
    { $limit: limit },
    { $project: { action: 1, summary: 1, createdAt: 1, actorId: 1, actorType: 1, organizationId: 1, scope: { $literal: "organization" } } },
    { $unionWith: { coll: PlatformAuditLog.collection.collectionName, pipeline: [{ $sort: { createdAt: -1 } }, { $limit: limit }, { $project: { action: 1, summary: 1, createdAt: 1, actorId: 1, actorType: { $literal: "super_admin" }, organizationId: 1, scope: { $literal: "platform" } } }] } },
    { $sort: { createdAt: -1 } },
    { $limit: limit },
    { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1 } }] } },
  ]);
  const users = await userDirectory(rows.map((r) => r.actorId as ObjectId | null));
  return rows.map((r) => ({
    id: String(r._id),
    action: r.action as string,
    summary: r.summary as string,
    createdAt: (r.createdAt as Date).toISOString(),
    scope: r.scope as "organization" | "platform",
    actorType: (r.actorType as string | undefined) ?? "client_user",
    actorName: r.actorId ? (users.get(String(r.actorId))?.fullName ?? "Unknown user") : "System",
    organizationId: r.organizationId ? String(r.organizationId) : null,
    organizationName: (r.org as { name: string }[])[0]?.name ?? null,
  }));
}

// =============================================================================
// Usage & analytics
// =============================================================================

export interface UsageRow {
  id: string;
  name: string;
  isSample: boolean;
  status: string;
  incomingCalls: number;
  answered: number;
  missed: number;
  durationSeconds: number;
  messagesSent: number;
  delivered: number;
  failed: number;
  plan: string | null;
  period: { start: string; end: string } | null;
  callMinutes: { used: number; limit: number | null };
  messages: { used: number; limit: number | null };
}

export async function getUsageAnalytics(q: RangeQuery) {
  const s = await scopeFor(q);
  const inRange = (field: string) => ({ [field]: { $gte: s.from, $lt: s.to } });
  const orgs = orgFilter(s);
  const keys = bucketKeys(s);

  const [orgDocs, callAgg, msgAgg, subs, callSeries, msgSeries] = await Promise.all([
    Organization.find(orgFilter(s, "_id"), { name: 1, isSample: 1, status: 1 }).sort({ name: 1 }).lean(),
    Call.aggregate<{ _id: ObjectId; incoming: number; answered: number; missed: number; seconds: number }>([
      { $match: { ...orgs, ...inRange("startedAt") } },
      {
        $group: {
          _id: "$organizationId",
          incoming: { $sum: { $cond: [{ $ne: ["$direction", "outbound"] }, 1, 0] } },
          answered: { $sum: { $cond: [{ $eq: ["$status", "answered"] }, 1, 0] } },
          missed: { $sum: { $cond: [{ $eq: ["$status", "missed"] }, 1, 0] } },
          seconds: { $sum: "$durationSeconds" },
        },
      },
    ]),
    WhatsappMessage.aggregate<{ _id: ObjectId; sent: number; delivered: number; failed: number }>([
      { $match: { ...orgs, direction: "outbound", ...inRange("createdAt") } },
      { $group: { _id: "$organizationId", sent: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } } } },
    ]),
    Subscription.find(orgs, { organizationId: 1, planName: 1, currentPeriodStart: 1, currentPeriodEnd: 1, callMinutesAllowance: 1, whatsappMessageAllowance: 1 }).lean(),
    Call.aggregate<{ _id: string; answered: number; missed: number; other: number }>([
      { $match: { ...orgs, ...inRange("startedAt") } },
      {
        $group: {
          _id: bucketExpr(s, "startedAt"),
          answered: { $sum: { $cond: [{ $eq: ["$status", "answered"] }, 1, 0] } },
          missed: { $sum: { $cond: [{ $eq: ["$status", "missed"] }, 1, 0] } },
          other: { $sum: { $cond: [{ $in: ["$status", ["answered", "missed"]] }, 0, 1] } },
        },
      },
    ]),
    WhatsappMessage.aggregate<{ _id: string; delivered: number; failed: number; other: number }>([
      { $match: { ...orgs, direction: "outbound", ...inRange("createdAt") } },
      {
        $group: {
          _id: bucketExpr(s, "createdAt"),
          delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
          other: { $sum: { $cond: [{ $in: ["$status", ["delivered", "failed"]] }, 0, 1] } },
        },
      },
    ]),
  ]);

  // Plan consumption for each organization's CURRENT billing period, deduplicated per source.
  const consumption = subs.length
    ? await UsageRecord.aggregate<{ _id: { org: ObjectId; metric: string }; total: number }>([
        { $match: { organizationId: { $in: subs.map((x) => x.organizationId) } } },
        { $lookup: { from: "subscriptions", localField: "organizationId", foreignField: "organizationId", as: "sub", pipeline: [{ $project: { currentPeriodStart: 1, currentPeriodEnd: 1 } }] } },
        { $addFields: { sub: { $first: "$sub" } } },
        { $match: { $expr: { $and: [{ $gte: ["$recordedFor", "$sub.currentPeriodStart"] }, { $lt: ["$recordedFor", "$sub.currentPeriodEnd"] }] } } },
        { $group: { _id: { org: "$organizationId", metric: "$metric", source: { $ifNull: [{ $concat: [{ $ifNull: ["$sourceType", ""] }, ":", { $toString: "$sourceId" }] }, { $toString: "$_id" }] } }, quantity: { $max: "$quantity" } } },
        { $group: { _id: { org: "$_id.org", metric: "$_id.metric" }, total: { $sum: "$quantity" } } },
      ] as PipelineStage[])
    : [];

  const calls = new Map(callAgg.map((c) => [c._id.toHexString(), c]));
  const msgs = new Map(msgAgg.map((m) => [m._id.toHexString(), m]));
  const subByOrg = new Map(subs.map((x) => [x.organizationId.toHexString(), x]));
  const used = new Map(consumption.map((c) => [`${c._id.org.toHexString()}:${c._id.metric}`, c.total]));

  const rows: UsageRow[] = orgDocs.map((o) => {
    const id = o._id.toHexString();
    const c = calls.get(id);
    const m = msgs.get(id);
    const sub = subByOrg.get(id);
    return {
      id,
      name: o.name,
      isSample: Boolean(o.isSample),
      status: o.status ?? "active",
      incomingCalls: c?.incoming ?? 0,
      answered: c?.answered ?? 0,
      missed: c?.missed ?? 0,
      durationSeconds: c?.seconds ?? 0,
      messagesSent: m?.sent ?? 0,
      delivered: m?.delivered ?? 0,
      failed: m?.failed ?? 0,
      plan: sub?.planName ?? null,
      period: sub ? { start: sub.currentPeriodStart, end: sub.currentPeriodEnd } : null,
      callMinutes: { used: used.get(`${id}:call_minutes`) ?? 0, limit: sub?.callMinutesAllowance ?? null },
      messages: { used: used.get(`${id}:whatsapp_messages`) ?? 0, limit: sub?.whatsappMessageAllowance ?? null },
    };
  });

  const totals = rows.reduce(
    (t, r) => ({
      incomingCalls: t.incomingCalls + r.incomingCalls,
      answered: t.answered + r.answered,
      missed: t.missed + r.missed,
      durationSeconds: t.durationSeconds + r.durationSeconds,
      messagesSent: t.messagesSent + r.messagesSent,
      delivered: t.delivered + r.delivered,
      failed: t.failed + r.failed,
    }),
    { incomingCalls: 0, answered: 0, missed: 0, durationSeconds: 0, messagesSent: 0, delivered: 0, failed: 0 },
  );

  return {
    range: { label: s.label, from: s.fromYmd, to: s.toYmd, granularity: s.granularity, tz: s.tz },
    rows,
    totals,
    callSeries: fill(keys, callSeries, ["answered", "missed", "other"]),
    messageSeries: fill(keys, msgSeries, ["delivered", "failed", "other"]),
  };
}
export type UsageAnalytics = Awaited<ReturnType<typeof getUsageAnalytics>>;

