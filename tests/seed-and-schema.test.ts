import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { DEMO_PASSWORD, seedDemoData, startDatabase, stopDatabase } from "./helpers";

before(startDatabase);
after(stopDatabase);

describe("schema setup", () => {
  test("creates every collection, validator and index without errors", async () => {
    const { getNativeDb } = await import("@/lib/db/connection");
    const { ensureSchema } = await import("@/lib/db/schema-setup");
    const db = await getNativeDb();
    const report = await ensureSchema(db);
    assert.deepEqual(report.indexErrors, []);
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
    for (const required of [
      "users", "organizations", "organization_members", "organization_settings", "subscription_plans", "subscriptions",
      "invoices", "payments", "leads", "client_onboarding", "call_provider_accounts", "whatsapp_provider_accounts",
      "phone_numbers", "call_workflows", "calls", "call_events", "consent_records", "whatsapp_templates", "whatsapp_messages",
      "enquiries", "usage_records", "support_tickets", "support_replies", "notifications", "audit_logs",
      "password_reset_tokens", "email_verification_tokens",
    ]) {
      assert.ok(names.has(required), `missing collection ${required}`);
    }
  });

  test("is idempotent (a second run changes nothing and reports no errors)", async () => {
    const { getNativeDb } = await import("@/lib/db/connection");
    const { ensureSchema } = await import("@/lib/db/schema-setup");
    const report = await ensureSchema(await getNativeDb());
    assert.deepEqual(report.indexErrors, []);
  });

  test("the database rejects documents that break a validator", async () => {
    const { getNativeDb } = await import("@/lib/db/connection");
    const db = await getNativeDb();
    await assert.rejects(db.collection("subscription_plans").insertOne({ code: "BAD CODE", name: "x" }), (e: { code?: number }) => e.code === 121);
    await assert.rejects(db.collection("platform_audit_logs").insertOne({ action: "x" }), (e: { code?: number }) => e.code === 121);
    await assert.rejects(db.collection("leads").insertOne({ source: "spam", status: "new", contactPerson: "x", email: "x@example.com", createdAt: new Date() }), (e: { code?: number }) => e.code === 121);
  });

  test("unique indexes prevent duplicate records", async () => {
    const { SubscriptionPlan } = await import("@/lib/db/models");
    const plan = { code: "dup-test", name: "Dup", currency: "GBP" as const, monthlyPrice: 1, yearlyPrice: 10, includedCallMinutes: 1, whatsappMessageLimit: 1, phoneNumberLimit: 1, teamMemberLimit: 1 };
    await SubscriptionPlan.create(plan);
    await assert.rejects(SubscriptionPlan.create(plan), (e: { code?: number }) => e.code === 11000);
  });
});

describe("demo seed", () => {
  test("creates Sunrise Hotel and Green Valley Resorts as independent SAMPLE DATA organizations", async () => {
    const result = await seedDemoData();
    assert.equal(result.organizations.length, 2);
    assert.deepEqual(result.organizations.map((o) => o.slug).sort(), ["green-valley-resorts", "sunrise-hotel"]);
    const { Organization, OrganizationMember, Call, Subscription, CallProviderAccount, WhatsappProviderAccount, PhoneNumber, ClientOnboarding } = await import("@/lib/db/models");

    const orgs = await Organization.find({ slug: { $in: ["sunrise-hotel", "green-valley-resorts"] } }).lean();
    assert.equal(orgs.length, 2);
    for (const org of orgs) {
      assert.equal(org.isSample, true);
      assert.equal(org.status, "active");
      assert.ok(org.primaryContact?.email?.endsWith("@example.com"));
      const sub = await Subscription.findOne({ organizationId: org._id }).lean();
      assert.ok(sub?.planRef, "subscription linked to a plan document");
      assert.ok(await ClientOnboarding.exists({ organizationId: org._id }));
      // Demo integrations are never live.
      for (const p of [...(await CallProviderAccount.find({ organizationId: org._id }).lean()), ...(await WhatsappProviderAccount.find({ organizationId: org._id }).lean())]) {
        assert.equal(p.isDemo, true);
        assert.notEqual(p.status, "live");
      }
      assert.equal(await PhoneNumber.countDocuments({ organizationId: org._id, status: "live" }), 0);
    }

    // Independence: no member, call or user is shared between the two organizations.
    const [a, b] = orgs;
    const membersA = new Set((await OrganizationMember.find({ organizationId: a!._id }).lean()).map((m) => m.userId.toHexString()));
    const membersB = (await OrganizationMember.find({ organizationId: b!._id }).lean()).map((m) => m.userId.toHexString());
    assert.ok(membersB.every((id) => !membersA.has(id)));
    assert.ok((await Call.countDocuments({ organizationId: a!._id })) > 100);
    assert.ok((await Call.countDocuments({ organizationId: b!._id })) > 100);
  });

  test("is idempotent: a second run creates nothing new", async () => {
    const { Organization, Invoice, SupportTicket, Lead, SubscriptionPlan, SubscriptionHistory } = await import("@/lib/db/models");
    const before = await Promise.all([Organization.countDocuments(), Invoice.countDocuments(), SupportTicket.countDocuments(), Lead.countDocuments(), SubscriptionPlan.countDocuments(), SubscriptionHistory.countDocuments()]);
    const result = await seedDemoData();
    assert.ok(result.organizations.every((o) => !o.created));
    assert.equal(result.leads, 0);
    const afterCounts = await Promise.all([Organization.countDocuments(), Invoice.countDocuments(), SupportTicket.countDocuments(), Lead.countDocuments(), SubscriptionPlan.countDocuments(), SubscriptionHistory.countDocuments()]);
    assert.deepEqual(afterCounts, before);
  });

  test("demo client logins get a Phase 1 (scrypt) hash, never a Super Admin role", async () => {
    const { getNativeDb } = await import("@/lib/db/connection");
    const users = await (await getNativeDb()).collection("users").find({ email: /@example\.com$/ }).toArray();
    assert.equal(users.length, 6);
    for (const u of users) {
      assert.match(String(u.passwordHash), /^scrypt\$/);
      assert.equal(u.platformRole, undefined);
    }
    assert.ok(DEMO_PASSWORD.length >= 12);
  });
});
