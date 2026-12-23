import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { call, seedDemoData, startDatabase, stopDatabase, superAdminSession, type Handler } from "./helpers";

let admin: Awaited<ReturnType<typeof superAdminSession>>;
const r = async (path: string) => (await import(`@/app/api/super-admin/${path}/route`)) as Record<string, Handler>;
async function planId(code: string) {
  const { SubscriptionPlan } = await import("@/lib/db/models");
  return (await SubscriptionPlan.findOne({ code }).lean())!._id.toHexString();
}
async function orgId(slug: string) {
  const { Organization } = await import("@/lib/db/models");
  return (await Organization.findOne({ slug }).lean())!._id.toHexString();
}

before(async () => {
  await startDatabase();
  await seedDemoData();
  admin = await superAdminSession();
});
after(stopDatabase);

describe("client creation", () => {
  test("creates organization, Client Admin, membership, settings, subscription, onboarding, invitation and audit in one go", async () => {
    const { POST } = await r("clients");
    const res = await call<{ organizationId: string; slug: string; clientAdminUserId: string; invitation: string }>(POST!, "/api/super-admin/clients", {
      method: "POST",
      cookie: admin.cookie,
      body: { organizationName: "Harbour Lights Hotel", industry: "Hospitality", country: "United Kingdom", contactName: "Nina Patel", contactEmail: "Nina.Patel@harbour.example.com", contactPhone: "+44 7700 900500", planId: await planId("professional"), billingInterval: "year", startTrial: true },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const data = res.body.data!;
    assert.equal(data.slug, "harbour-lights-hotel");
    assert.equal(data.invitation, "sent");
    // Nothing secret in the response.
    assert.doesNotMatch(JSON.stringify(res.body), /password|token|hash|!unset/i);

    const m = await import("@/lib/db/models");
    const { toObjectId } = await import("@/lib/db/ids");
    const id = toObjectId(data.organizationId);
    const org = await m.Organization.findById(id).lean();
    assert.equal(org?.status, "active");
    assert.equal(org?.isSample, false);
    const user = await m.User.findById(data.clientAdminUserId).select("+passwordHash").lean();
    assert.equal(user?.email, "nina.patel@harbour.example.com", "email is normalized");
    assert.match(user!.passwordHash, /^!unset\$/, "no usable password until the invitation is accepted");
    assert.equal(user?.platformRole, undefined);
    const member = await m.OrganizationMember.findOne({ organizationId: id }).lean();
    assert.equal(member?.role, "client_admin");
    assert.equal(member?.status, "invited");
    assert.ok(await m.OrganizationSettings.exists({ organizationId: id }));
    assert.ok(await m.GreetingSettings.exists({ organizationId: id }));
    const sub = await m.Subscription.findOne({ organizationId: id }).lean();
    assert.equal(sub?.status, "trialing");
    assert.equal(sub?.planId, "professional");
    assert.equal(sub?.billingInterval, "year");
    assert.ok(sub?.trialEndsAt);
    assert.equal(await m.SubscriptionHistory.countDocuments({ organizationId: id, changeType: "created" }), 1);
    assert.ok(await m.ClientOnboarding.exists({ organizationId: id }));
    assert.equal(await m.WorkspaceAuthToken.countDocuments({ userId: user!._id, purpose: "invite", usedAt: null }), 1);
    assert.ok(await m.AuditLog.exists({ organizationId: id, action: "client.created", actorId: admin.userId }));

    const { devOutbox } = await import("@/lib/mail");
    const mail = devOutbox().find((x) => x.to === "nina.patel@harbour.example.com");
    assert.match(mail!.link, /^http:\/\/localhost:3001\/update-password\?token=/, "invite points at the client workspace");
  });

  test("rolls everything back when a step fails (inactive plan)", async () => {
    const m = await import("@/lib/db/models");
    const plan = await m.SubscriptionPlan.create({ code: "retired", name: "Retired", currency: "GBP", monthlyPrice: 1, yearlyPrice: 10, includedCallMinutes: 1, whatsappMessageLimit: 1, phoneNumberLimit: 1, teamMemberLimit: 1, isActive: false });
    const counts = async () => Promise.all([m.Organization.countDocuments(), m.User.countDocuments(), m.OrganizationMember.countDocuments(), m.Subscription.countDocuments(), m.AuditLog.countDocuments()]);
    const before = await counts();
    const { POST } = await r("clients");
    const res = await call(POST!, "/api/super-admin/clients", { method: "POST", cookie: admin.cookie, body: { organizationName: "Rollback Ltd", contactName: "Rob", contactEmail: "rob@rollback.example.com", planId: plan._id.toHexString() } });
    assert.equal(res.status, 422);
    assert.deepEqual(await counts(), before);
  });

  test("rolls back a failure in the middle of the transaction (after the organization was written)", async () => {
    const m = await import("@/lib/db/models");
    const { createClient } = await import("@/lib/services/clients");
    const before = await m.Organization.countDocuments();
    // Make the onboarding insert fail: a document for this name's org can't exist yet, so break the collection's validator instead.
    const { getNativeDb } = await import("@/lib/db/connection");
    const db = await getNativeDb();
    await db.command({ collMod: "client_onboarding", validator: { $jsonSchema: { bsonType: "object", required: ["neverPresent"] } } });
    try {
      await assert.rejects(
        createClient({ userId: admin.userId, email: admin.email, fullName: "Test", ip: null, userAgent: null }, { organizationName: "Midway Failure Ltd", industry: null, country: null, timezone: "Europe/London", contactName: "Mid", contactEmail: "mid@midway.example.com", contactPhone: null, jobTitle: null, planId: await planId("starter"), billingInterval: "month", startTrial: false, sendInvite: true }),
      );
    } finally {
      const { ensureSchema } = await import("@/lib/db/schema-setup");
      await ensureSchema(db);
    }
    assert.equal(await m.Organization.countDocuments(), before);
    assert.equal(await m.User.countDocuments({ email: "mid@midway.example.com" }), 0);
  });

  test("validates input (required fields, email, phone, plan id) with field errors", async () => {
    const { POST } = await r("clients");
    const res = await call(POST!, "/api/super-admin/clients", { method: "POST", cookie: admin.cookie, body: { organizationName: "", contactName: "", contactEmail: "not-an-email", contactPhone: "abc", planId: "123" } });
    assert.equal(res.status, 400);
    const fe = res.body.error?.details?.fieldErrors as Record<string, string>;
    for (const k of ["organizationName", "contactName", "contactEmail", "contactPhone", "planId"]) assert.ok(fe[k], `field error for ${k}`);
  });
});

describe("client list and detail", () => {
  test("search, filter, sort and paginate", async () => {
    const { GET } = await r("clients");
    type ListBody = { rows: { id: string; name: string; plan: { code: string } | null; accountStatus: string; isSample: boolean }[]; total: number; page: number; pageSize: number };
    const all = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { sort: "name", dir: "asc" } });
    assert.equal(all.status, 200);
    const names = all.body.data!.rows.map((x) => x.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
    assert.ok(all.body.data!.total >= 3);

    const search = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { q: "sunrise" } });
    assert.deepEqual(search.body.data!.rows.map((x) => x.name), ["Sunrise Hotel"]);
    const regexSafe = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { q: ".*" } });
    assert.equal(regexSafe.status, 200);
    assert.equal(regexSafe.body.data!.total, 0, "search text is escaped, not run as a regex");

    const sample = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { sample: "only" } });
    assert.ok(sample.body.data!.rows.every((x) => x.isSample));
    const trial = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { status: "trial" } });
    assert.ok(trial.body.data!.rows.some((x) => x.name === "Harbour Lights Hotel"));
    assert.ok(trial.body.data!.rows.every((x) => x.accountStatus === "trial"));
    const page2 = await call<ListBody>(GET!, "/api/super-admin/clients", { cookie: admin.cookie, query: { page: "2" } });
    assert.equal(page2.body.data!.page, 2);
    assert.equal(page2.body.data!.rows.length, 0);
  });

  test("detail shows the client without exposing provider configuration or password hashes", async () => {
    const id = await orgId("sunrise-hotel");
    const { GET } = await r("clients/[id]");
    const res = await call<Record<string, unknown>>(GET!, `/api/super-admin/clients/${id}`, { cookie: admin.cookie, params: { id } });
    assert.equal(res.status, 200);
    const json = JSON.stringify(res.body);
    assert.doesNotMatch(json, /publicConfig|passwordHash|scrypt\$|secretCiphertext|tokenHash/);
    const d = res.body.data as { organization: { name: string }; members: unknown[]; invoices: { organizationId?: string }[]; phoneNumbers: unknown[] };
    assert.equal(d.organization.name, "Sunrise Hotel");
    assert.equal(d.members.length, 3);
    assert.equal(d.phoneNumbers.length, 2);
  });

  test("tenant data never crosses: Sunrise's detail contains only Sunrise records", async () => {
    const sunrise = await orgId("sunrise-hotel");
    const green = await orgId("green-valley-resorts");
    const { GET } = await r("clients/[id]/invoices");
    const res = await call<{ rows: { organizationId: string }[] }>(GET!, `/api/super-admin/clients/${sunrise}/invoices`, { cookie: admin.cookie, params: { id: sunrise }, query: { org: green } });
    assert.equal(res.status, 200);
    assert.ok(res.body.data!.rows.length >= 4);
    assert.ok(res.body.data!.rows.every((x) => x.organizationId === sunrise), "the org in the path wins over a query parameter");
  });
});

describe("client lifecycle", () => {
  test("suspend and activate, with conflicts on repeats and an audit trail", async () => {
    const id = await orgId("sunrise-hotel");
    const { POST } = await r("clients/[id]/status");
    const suspend = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "suspend", reason: "Test suspension" } });
    assert.equal(suspend.status, 200);
    const again = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "suspend" } });
    assert.equal(again.status, 409);
    const m = await import("@/lib/db/models");
    const org = await m.Organization.findById(id).lean();
    assert.equal(org?.status, "suspended");
    assert.equal(org?.statusReason, "Test suspension");
    assert.equal(String(org?.statusChangedBy), admin.userId.toHexString());
    const activate = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "activate" } });
    assert.equal(activate.status, 200);
    assert.equal((await m.Organization.findById(id).lean())?.status, "active");
    assert.equal(await m.AuditLog.countDocuments({ organizationId: org!._id, action: { $in: ["client.suspended", "client.activated"] } }), 2);
  });

  test("edit details and onboarding steps", async () => {
    const id = await orgId("green-valley-resorts");
    const { PATCH } = await r("clients/[id]");
    const res = await call(PATCH!, `/x`, { method: "PATCH", cookie: admin.cookie, params: { id }, body: { name: "Green Valley Resorts & Spa", contactPhone: "+44 1632 960199" } });
    assert.equal(res.status, 200);
    const m = await import("@/lib/db/models");
    const org = await m.Organization.findById(id).lean();
    assert.equal(org?.name, "Green Valley Resorts & Spa");
    assert.equal(org?.slug, "green-valley-resorts", "the slug is stable");
    const onboarding = await r("clients/[id]/onboarding");
    const step = await call(onboarding.PATCH!, `/x`, { method: "PATCH", cookie: admin.cookie, params: { id }, body: { step: "go_live", completed: true } });
    assert.equal(step.status, 200);
    const doc = await m.ClientOnboarding.findOne({ organizationId: org!._id }).lean();
    assert.equal(doc?.steps.find((s) => s.key === "go_live")?.completed, true);
    const bad = await call(onboarding.PATCH!, `/x`, { method: "PATCH", cookie: admin.cookie, params: { id }, body: { step: "hack", completed: true } });
    assert.equal(bad.status, 400);
  });
});

describe("subscriptions", () => {
  test("upgrade and downgrade are classified and kept in history", async () => {
    const id = await orgId("green-valley-resorts");
    const { PUT } = await r("clients/[id]/subscription");
    const up = await call<{ changeType: string }>(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: await planId("professional"), billingInterval: "month", reason: "Growing" } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.data?.changeType, "upgrade");
    const down = await call<{ changeType: string }>(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: await planId("starter"), billingInterval: "month" } });
    assert.equal(down.body.data?.changeType, "downgrade");
    const interval = await call<{ changeType: string }>(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: await planId("starter"), billingInterval: "year" } });
    assert.equal(interval.body.data?.changeType, "interval_change");

    const m = await import("@/lib/db/models");
    const sub = await m.Subscription.findOne({ organizationId: id }).lean();
    assert.equal(sub?.planId, "starter");
    assert.equal(sub?.priceAmount, 590);
    assert.equal(sub?.teamMemberLimit, 5);
    const history = await m.SubscriptionHistory.find({ organizationId: id }).sort({ createdAt: 1 }).lean();
    assert.deepEqual(history.map((h) => h.changeType), ["created", "upgrade", "downgrade", "interval_change"]);
    assert.equal(await m.AuditLog.countDocuments({ organizationId: sub!.organizationId, action: /^subscription\./ }), 3);
  });

  test("invalid and inactive plans are refused", async () => {
    const id = await orgId("green-valley-resorts");
    const { PUT } = await r("clients/[id]/subscription");
    assert.equal((await call(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: "zzz", billingInterval: "month" } })).status, 400);
    assert.equal((await call(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: "65f000000000000000000099", billingInterval: "month" } })).status, 404);
    assert.equal((await call(PUT!, `/x`, { method: "PUT", cookie: admin.cookie, params: { id }, body: { planId: await planId("retired"), billingInterval: "month" } })).status, 422);
  });

  test("trial extension, conversion, renewal and cancellation", async () => {
    const m = await import("@/lib/db/models");
    const org = await m.Organization.findOne({ name: "Harbour Lights Hotel" }).lean();
    const sub = await m.Subscription.findOne({ organizationId: org!._id }).lean();
    const id = sub!._id.toHexString();
    const { POST } = await r("subscriptions/[id]");
    const extend = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "extend_trial", days: 7 } });
    assert.equal(extend.status, 200, JSON.stringify(extend.body));
    const extended = await m.Subscription.findById(id).lean();
    const { addDays } = await import("@/lib/dates");
    assert.equal(extended?.trialEndsAt, addDays(sub!.trialEndsAt!, 7));
    const convert = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "end_trial" } });
    assert.equal(convert.status, 200);
    assert.equal((await m.Subscription.findById(id).lean())?.status, "active");
    const notTrial = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "extend_trial", days: 3 } });
    assert.ok([409, 422].includes(notTrial.status), `extend after conversion → ${notTrial.status}`);
    const renew = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "renew" } });
    assert.equal(renew.status, 200);
    const cancel = await call(POST!, `/x`, { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "cancel_at_period_end", value: true } });
    assert.equal(cancel.status, 200);
    assert.equal((await m.Subscription.findById(id).lean())?.cancelAtPeriodEnd, true);
    const { GET } = await r("subscriptions/[id]");
    const detail = await call<{ history: { changeType: string }[] }>(GET!, `/x`, { cookie: admin.cookie, params: { id } });
    assert.ok(detail.body.data!.history.length >= 5);
  });

  test("plans: create, update (code is permanent), list with subscriber counts", async () => {
    const plans = await r("plans");
    const body = { code: "scale-up", name: "Scale Up", description: "", currency: "GBP", monthlyPrice: 249, yearlyPrice: 2490, includedCallMinutes: 3000, whatsappMessageLimit: 2500, phoneNumberLimit: 5, teamMemberLimit: 25, features: ["reports", "custom_workflows"] };
    const created = await call<{ id: string }>(plans.POST!, "/api/super-admin/plans", { method: "POST", cookie: admin.cookie, body });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const dup = await call(plans.POST!, "/api/super-admin/plans", { method: "POST", cookie: admin.cookie, body });
    assert.equal(dup.status, 409);
    const badFeature = await call(plans.POST!, "/api/super-admin/plans", { method: "POST", cookie: admin.cookie, body: { ...body, code: "x-plan", features: ["free_money"] } });
    assert.equal(badFeature.status, 400);
    const one = await r("plans/[id]");
    const id = created.body.data!.id;
    const codeChange = await call(one.PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { code: "renamed" } });
    assert.equal(codeChange.status, 400, "the plan code can't be changed");
    const upd = await call(one.PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { monthlyPrice: 259, isActive: false } });
    assert.equal(upd.status, 200);
    const list = await call<{ code: string; subscribers: number }[]>(plans.GET!, "/api/super-admin/plans", { cookie: admin.cookie });
    const starter = list.body.data!.find((p) => p.code === "starter");
    assert.ok(starter && starter.subscribers >= 1);
  });
});
