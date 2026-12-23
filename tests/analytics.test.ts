import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { call, seedDemoData, startDatabase, stopDatabase, superAdminSession, type Handler } from "./helpers";

let admin: Awaited<ReturnType<typeof superAdminSession>>;
const r = async (path: string) => (await import(`@/app/api/super-admin/${path}/route`)) as Record<string, Handler>;

type Dashboard = Awaited<ReturnType<typeof import("@/lib/services/analytics").getDashboard>>;
type Usage = Awaited<ReturnType<typeof import("@/lib/services/analytics").getUsageAnalytics>>;

before(async () => {
  await startDatabase();
  await seedDemoData();
  admin = await superAdminSession();
});
after(stopDatabase);

/** The same range the API resolves, so the raw counts below use identical bounds. */
async function bounds(range: string) {
  const { rangeFrom } = await import("@/lib/services/common");
  return rangeFrom({ range });
}

describe("dashboard metrics match the raw collections", () => {
  test("organizations, calls, messages, leads, subscriptions, tickets (last 30 days)", async () => {
    const { GET } = await r("dashboard");
    const res = await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { range: "30d" } });
    assert.equal(res.status, 200);
    const d = res.body.data!;
    const m = await import("@/lib/db/models");
    const { from, to } = await bounds("30d");
    const inRange = (f: string) => ({ [f]: { $gte: from, $lt: to } });

    assert.equal(d.metrics.totalOrganizations, await m.Organization.countDocuments());
    assert.equal(d.metrics.suspendedOrganizations, await m.Organization.countDocuments({ status: "suspended" }));
    assert.equal(d.metrics.activeOrganizations + d.metrics.trialOrganizations + d.metrics.suspendedOrganizations, d.metrics.totalOrganizations);
    assert.equal(d.metrics.totalCalls, await m.Call.countDocuments(inRange("startedAt")));
    assert.ok(d.metrics.totalCalls > 0, "the demo data has calls in the last 30 days");
    assert.equal(d.metrics.totalMessages, await m.WhatsappMessage.countDocuments({ direction: "outbound", ...inRange("createdAt") }));
    assert.equal(d.metrics.deliveredMessages, await m.WhatsappMessage.countDocuments({ direction: "outbound", status: "delivered", ...inRange("createdAt") }));
    assert.equal(d.metrics.failedMessages, await m.WhatsappMessage.countDocuments({ direction: "outbound", status: "failed", ...inRange("createdAt") }));
    assert.equal(d.metrics.newLeads, await m.Lead.countDocuments(inRange("createdAt")));
    assert.equal(d.metrics.activeSubscriptions, await m.Subscription.countDocuments({ status: "active" }));
    assert.equal(d.metrics.openTickets, await m.SupportTicket.countDocuments({ status: { $in: ["open", "in_progress"] } }));
    assert.equal(d.range.granularity, "day");
    assert.equal(d.charts.usage.length, 30, "every day in the range is present, empty days as zero");
    assert.equal(d.charts.usage.reduce((a, b) => a + b.values.calls!, 0), d.metrics.totalCalls);
  });

  test("MRR and outstanding balances", async () => {
    const { GET } = await r("dashboard");
    const d = (await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie })).body.data!;
    const m = await import("@/lib/db/models");
    const subs = await m.Subscription.find({ status: { $in: ["active", "past_due"] }, currency: "GBP" }).lean();
    const expectedMrr = subs.reduce((a, s) => a + (s.billingInterval === "year" ? (s.priceAmount ?? 0) / 12 : (s.priceAmount ?? 0)), 0);
    assert.equal(d.metrics.mrr.find((x) => x.currency === "GBP")?.amount, Math.round(expectedMrr * 100) / 100);
    assert.equal(d.metrics.mrr.find((x) => x.currency === "GBP")?.amount, 59 + 149, "Starter + Professional demo subscriptions");

    const open = await m.Invoice.find({ status: "open", currency: "GBP" }).lean();
    let expected = 0;
    for (const inv of open) {
      const paid = (await m.Payment.find({ invoiceId: inv._id, status: "succeeded" }).lean()).reduce((a, p) => a + p.amount, 0);
      expected += Math.max(0, inv.amount - paid);
    }
    const gbp = d.metrics.outstanding.find((x) => x.currency === "GBP")!;
    assert.equal(gbp.amount, expected);
    assert.equal(gbp.amount, 149 + 25, "the two demo open invoices");
    assert.equal(gbp.overdue, 1, "Green Valley's invoice is overdue");
  });

  test("excluding sample data removes the demo organizations from every metric", async () => {
    const { GET } = await r("dashboard");
    const d = (await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { sample: "exclude" } })).body.data!;
    const m = await import("@/lib/db/models");
    assert.equal(d.metrics.totalOrganizations, await m.Organization.countDocuments({ isSample: { $ne: true } }));
    assert.equal(d.metrics.totalCalls, 0);
    assert.equal(d.metrics.totalMessages, 0);
    assert.deepEqual(d.metrics.mrr, []);
    assert.equal(d.range.excludeSample, true);
  });

  test("filtering by organization: per-organization figures add up to the total (no double counting)", async () => {
    const { GET } = await r("dashboard");
    const m = await import("@/lib/db/models");
    const orgs = await m.Organization.find({ isSample: true }).lean();
    const total = (await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { range: "90d" } })).body.data!;
    let sumCalls = 0;
    let sumMsgs = 0;
    for (const o of orgs) {
      const one = (await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { range: "90d", org: o._id.toHexString() } })).body.data!;
      assert.equal(one.metrics.totalOrganizations, 1);
      assert.equal(one.metrics.totalCalls, await m.Call.countDocuments({ organizationId: o._id, startedAt: { $gte: new Date(Date.now() - 100 * 86_400_000) } }));
      sumCalls += one.metrics.totalCalls;
      sumMsgs += one.metrics.totalMessages;
    }
    assert.equal(sumCalls, total.metrics.totalCalls);
    assert.equal(sumMsgs, total.metrics.totalMessages);
    assert.equal(total.range.granularity, "month", "long ranges switch to monthly buckets");
  });

  test("a custom date range is respected; an invalid one falls back instead of erroring", async () => {
    const { GET } = await r("dashboard");
    const m = await import("@/lib/db/models");
    const { addDays, ymdInTz } = await import("@/lib/dates");
    const today = ymdInTz(new Date(), "Europe/London");
    const from = addDays(today, -6);
    const res = (await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { range: "custom", from, to: today } })).body.data!;
    assert.equal(res.range.from, from);
    assert.equal(res.range.to, today);
    const { zonedDayStart } = await import("@/lib/dates");
    assert.equal(res.metrics.totalCalls, await m.Call.countDocuments({ startedAt: { $gte: zonedDayStart(from, "Europe/London"), $lt: zonedDayStart(addDays(today, 1), "Europe/London") } }));
    const invalid = await call<Dashboard>(GET!, "/api/super-admin/dashboard", { cookie: admin.cookie, query: { range: "custom", from: "2025-13-45", to: "nope" } });
    assert.equal(invalid.status, 200);
  });
});

describe("usage analytics", () => {
  test("rows per organization add up to the totals and match raw counts", async () => {
    const { GET } = await r("usage");
    const u = (await call<Usage>(GET!, "/api/super-admin/usage", { cookie: admin.cookie, query: { range: "30d" } })).body.data!;
    const m = await import("@/lib/db/models");
    const { from, to } = await bounds("30d");
    assert.equal(u.totals.incomingCalls, u.rows.reduce((a, x) => a + x.incomingCalls, 0));
    assert.equal(u.totals.incomingCalls, await m.Call.countDocuments({ startedAt: { $gte: from, $lt: to } }));
    for (const row of u.rows.filter((x) => x.isSample)) {
      assert.equal(row.messagesSent, await m.WhatsappMessage.countDocuments({ organizationId: row.id, direction: "outbound", createdAt: { $gte: from, $lt: to } }));
    }
  });

  test("plan consumption counts a duplicated usage event once", async () => {
    const m = await import("@/lib/db/models");
    const org = await m.Organization.findOne({ slug: "sunrise-hotel" }).lean();
    const sub = await m.Subscription.findOne({ organizationId: org!._id }).lean();
    const { GET } = await r("clients/[id]/usage");
    const id = org!._id.toHexString();
    const before = (await call<Usage>(GET!, "/x", { cookie: admin.cookie, params: { id } })).body.data!.rows[0]!;
    const usage = await m.UsageRecord.findOne({ organizationId: org!._id, metric: "call_minutes", recordedFor: { $gte: sub!.currentPeriodStart, $lt: sub!.currentPeriodEnd } }).lean();
    assert.ok(usage, "there is call usage in the current period");
    // The same billable call reported twice (e.g. a retried webhook). The unique index blocks an exact duplicate, so simulate one written before the index existed.
    const { getNativeDb } = await import("@/lib/db/connection");
    const col = (await getNativeDb()).collection("usage_records");
    await col.dropIndex("usage_source_unique");
    await col.insertOne({ ...usage, _id: new (await import("@/lib/db/ids")).ObjectId() });
    const afterDup = (await call<Usage>(GET!, "/x", { cookie: admin.cookie, params: { id } })).body.data!.rows[0]!;
    assert.equal(afterDup.callMinutes.used, before.callMinutes.used, "duplicate source counted once");
    assert.equal(afterDup.callMinutes.limit, sub!.callMinutesAllowance);
    await col.deleteOne({ _id: { $ne: usage!._id }, sourceId: usage!.sourceId, sourceType: usage!.sourceType });
    const { ensureSchema } = await import("@/lib/db/schema-setup");
    assert.deepEqual((await ensureSchema(await getNativeDb())).indexErrors, []);
  });

  test("a client's usage endpoint only reports that client", async () => {
    const m = await import("@/lib/db/models");
    const sunrise = await m.Organization.findOne({ slug: "sunrise-hotel" }).lean();
    const green = await m.Organization.findOne({ slug: "green-valley-resorts" }).lean();
    const { GET } = await r("clients/[id]/usage");
    const id = sunrise!._id.toHexString();
    const u = (await call<Usage>(GET!, "/x", { cookie: admin.cookie, params: { id }, query: { org: green!._id.toHexString() } })).body.data!;
    assert.deepEqual(u.rows.map((x) => x.name), ["Sunrise Hotel"]);
  });
});
