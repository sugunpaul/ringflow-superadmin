import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { call, seedDemoData, startDatabase, stopDatabase, superAdminSession, type Handler } from "./helpers";

let admin: Awaited<ReturnType<typeof superAdminSession>>;
const r = async (path: string) => (await import(`@/app/api/super-admin/${path}/route`)) as Record<string, Handler>;
async function org(slug: string) {
  const { Organization } = await import("@/lib/db/models");
  return (await Organization.findOne({ slug }).lean())!;
}

before(async () => {
  await startDatabase();
  await seedDemoData();
  admin = await superAdminSession();
});
after(stopDatabase);

describe("billing", () => {
  test("invoice → partial payment → full payment; overpayment refused; audit entries written", async () => {
    const gv = await org("green-valley-resorts");
    const invoices = await r("invoices");
    const created = await call<{ id: string; invoiceNumber: string }>(invoices.POST!, "/api/super-admin/invoices", {
      method: "POST",
      cookie: admin.cookie,
      body: { organizationId: gv._id.toHexString(), description: "Onboarding workshop", amount: 300, currency: "GBP", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.match(created.body.data!.invoiceNumber, /^RF-\d{6}-\d{6}$/);
    const id = created.body.data!.id;

    const pay = await r("invoices/[id]/payments");
    const part = await call<{ invoiceStatus: string; balance: number }>(pay.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { amount: 100, method: "bank_transfer", paidOn: "2026-12-10", reference: "BACS-1" } });
    assert.equal(part.status, 201, JSON.stringify(part.body));
    assert.equal(part.body.data!.invoiceStatus, "open");
    assert.equal(part.body.data!.balance, 200);
    const over = await call(pay.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { amount: 250, method: "card", paidOn: "2026-12-11" } });
    assert.equal(over.status, 422);
    const rest = await call<{ invoiceStatus: string }>(pay.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { amount: 200, method: "card", paidOn: "2026-12-12" } });
    assert.equal(rest.body.data!.invoiceStatus, "paid");
    const again = await call(pay.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { amount: 1, method: "card", paidOn: "2026-12-12" } });
    assert.ok([409, 422].includes(again.status), `payment on a paid invoice → ${again.status}`);

    const m = await import("@/lib/db/models");
    const inv = await m.Invoice.findById(id).lean();
    assert.equal(inv?.status, "paid");
    assert.equal(String(inv?.organizationId), gv._id.toHexString());
    const payments = await m.Payment.find({ invoiceId: inv!._id }).lean();
    assert.equal(payments.length, 2);
    assert.ok(payments.every((p) => String(p.organizationId) === gv._id.toHexString() && p.provider === "manual"));
    assert.equal(await m.AuditLog.countDocuments({ organizationId: gv._id, action: /^(invoice|payment)\./ }), 3);
  });

  test("void and list with outstanding summary", async () => {
    const sunrise = await org("sunrise-hotel");
    const invoices = await r("invoices");
    const created = await call<{ id: string }>(invoices.POST!, "/api/super-admin/invoices", { method: "POST", cookie: admin.cookie, body: { organizationId: sunrise._id.toHexString(), description: "Mistake", amount: 10, currency: "GBP", periodStart: "2026-12-01", periodEnd: "2026-12-01" } });
    const id = created.body.data!.id;
    const one = await r("invoices/[id]");
    assert.equal((await call(one.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "void", reason: "Raised in error" } })).status, 200);
    assert.ok([409, 422].includes((await call(one.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { action: "void" } })).status));
    const list = await call<{ rows: { id: string; status: string }[]; summary: { currency: string; outstanding: number; overdue: number }[] }>(invoices.GET!, "/api/super-admin/invoices", { cookie: admin.cookie, query: { status: "open" } });
    assert.ok(list.body.data!.rows.every((x) => x.status === "open"));
    assert.equal(list.body.data!.summary.find((s) => s.currency === "GBP")?.outstanding, 149 + 25);
    const overdue = await call<{ rows: unknown[] }>(invoices.GET!, "/api/super-admin/invoices", { cookie: admin.cookie, query: { overdue: "1" } });
    assert.equal(overdue.body.data!.rows.length, 1);
    const payments = await r("payments");
    const pl = await call<{ rows: unknown[]; totals: { currency: string; succeeded: number }[] }>(payments.GET!, "/api/super-admin/payments", { cookie: admin.cookie });
    assert.ok(pl.body.data!.rows.length >= 6);
  });

  test("an invoice for an unknown organization is refused", async () => {
    const invoices = await r("invoices");
    const res = await call(invoices.POST!, "/api/super-admin/invoices", { method: "POST", cookie: admin.cookie, body: { organizationId: "65f000000000000000000123", description: "x", amount: 1, currency: "GBP", periodStart: "2026-12-01", periodEnd: "2026-12-01" } });
    assert.equal(res.status, 404);
  });
});

describe("support", () => {
  test("reply reaches the client (reply + notification in their organization); internal notes don't", async () => {
    const sunrise = await org("sunrise-hotel");
    const m = await import("@/lib/db/models");
    const ticket = await m.SupportTicket.findOne({ organizationId: sunrise._id, status: "open" }).lean();
    const id = ticket!._id.toHexString();
    const replies = await r("support/tickets/[id]/replies");
    const reply = await call<{ status: string }>(replies.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { body: "Thanks, we're looking into the failed messages now." } });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    assert.equal(reply.body.data!.status, "awaiting_customer");
    const saved = await m.SupportReply.findOne({ ticketId: ticket!._id, authorType: "support" }).sort({ createdAt: -1 }).lean();
    assert.equal(String(saved?.organizationId), sunrise._id.toHexString());
    const note = await m.Notification.findOne({ organizationId: sunrise._id, userId: ticket!.createdBy, link: `/app/support/${id}` }).lean();
    assert.ok(note, "the client who opened the ticket is notified");

    const notes = await r("support/tickets/[id]/notes");
    assert.equal((await call(notes.POST!, "/x", { method: "POST", cookie: admin.cookie, params: { id }, body: { body: "Internal: check Meta account status." } })).status, 201);
    assert.equal(await m.SupportReply.countDocuments({ ticketId: ticket!._id, body: /Internal: check Meta/ }), 0, "internal notes never go into support_replies");
    const detail = await call<{ replies: unknown[]; notes: { body: string }[]; history: unknown[] }>((await r("support/tickets/[id]")).GET!, "/x", { cookie: admin.cookie, params: { id } });
    assert.equal(detail.body.data!.notes.length, 1);
    assert.ok(detail.body.data!.history.length >= 1);
  });

  test("assign to a Super Admin only; priority and status changes are recorded", async () => {
    const m = await import("@/lib/db/models");
    const gv = await org("green-valley-resorts");
    const ticket = await m.SupportTicket.findOne({ organizationId: gv._id, status: "open" }).lean();
    const id = ticket!._id.toHexString();
    const { PATCH } = await r("support/tickets/[id]");
    const client = await m.User.findOne({ email: "greenvalley.admin@example.com" }).lean();
    const bad = await call(PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { assignedTo: client!._id.toHexString() } });
    assert.equal(bad.status, 422);
    const ok = await call<{ changed: string[] }>(PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { assignedTo: admin.userId.toHexString(), priority: "urgent", status: "in_progress" } });
    assert.deepEqual(ok.body.data!.changed.sort(), ["assignedTo", "priority", "status"]);
    assert.ok(await m.AuditLog.exists({ organizationId: gv._id, action: "support_ticket.updated" }));
    const list = await call<{ rows: { id: string }[] }>((await r("support/tickets")).GET!, "/api/super-admin/support/tickets", { cookie: admin.cookie, query: { assigned: "me" } });
    assert.deepEqual(list.body.data!.rows.map((x) => x.id), [id]);
  });
});

describe("leads", () => {
  test("create, assign, move through statuses with history, filter", async () => {
    const leads = await r("leads");
    const created = await call<{ id: string }>(leads.POST!, "/api/super-admin/leads", {
      method: "POST",
      cookie: admin.cookie,
      body: { businessName: "Riverside Vets", contactPerson: "Dr Ana Silva", email: "ana@riverside-vets.example.com", phone: "+44 7700 900777", status: "new", assignedTo: admin.userId.toHexString(), followUpDate: "2026-12-30" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.data!.id;
    const one = await r("leads/[id]");
    for (const status of ["contacted", "qualified", "proposal_sent", "converted"]) {
      const res = await call(one.PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { status } });
      assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.body)}`);
    }
    const bad = await call(one.PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { status: "won" } });
    assert.equal(bad.status, 400);
    const m = await import("@/lib/db/models");
    const lead = await m.Lead.findById(id).lean();
    assert.deepEqual(lead!.statusHistory.map((h) => h.status), ["new", "contacted", "qualified", "proposal_sent", "converted"]);
    assert.equal(lead!.source, "manual");
    const notAdmin = await m.User.findOne({ email: "sunrise.admin@example.com" }).lean();
    const assignBad = await call(one.PATCH!, "/x", { method: "PATCH", cookie: admin.cookie, params: { id }, body: { assignedTo: notAdmin!._id.toHexString() } });
    assert.equal(assignBad.status, 422, "leads can only be assigned to Super Admins");

    const list = await call<{ rows: { id: string }[]; counts: Record<string, number> }>(leads.GET!, "/api/super-admin/leads", { cookie: admin.cookie, query: { q: "riverside" } });
    assert.deepEqual(list.body.data!.rows.map((x) => x.id), [id]);
    const qualified = await call<{ rows: { status: string }[] }>(leads.GET!, "/api/super-admin/leads", { cookie: admin.cookie, query: { status: "qualified" } });
    assert.ok(qualified.body.data!.rows.every((x) => x.status === "qualified"));
    assert.equal(await m.PlatformAuditLog.countDocuments({ action: /^lead\./ }), 5);
  });
});

describe("notifications", () => {
  test("broadcast to one organization's admins only, and alerts reflect live data", async () => {
    const sunrise = await org("sunrise-hotel");
    const { POST, GET } = await r("notifications");
    const bad = await call(POST!, "/api/super-admin/notifications", { method: "POST", cookie: admin.cookie, body: { title: "Hi", body: "x", audience: "org_admins", link: "https://evil.example" } });
    assert.equal(bad.status, 400);
    const sent = await call<{ recipients: number }>(POST!, "/api/super-admin/notifications", { method: "POST", cookie: admin.cookie, body: { title: "Planned maintenance", body: "Short maintenance on Sunday 02:00–03:00.", audience: "org_admins", organizationId: sunrise._id.toHexString(), link: "/app/dashboard" } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.data!.recipients, 1);
    const m = await import("@/lib/db/models");
    const docs = await m.Notification.find({ title: "Planned maintenance" }).lean();
    assert.equal(docs.length, 1);
    assert.equal(String(docs[0]!.organizationId), sunrise._id.toHexString());
    const list = await call<{ alerts: { id: string }[]; sent: { title: string; recipients: number }[] }>(GET!, "/api/super-admin/notifications", { cookie: admin.cookie });
    assert.ok(list.body.data!.sent.some((s) => s.title === "Planned maintenance" && s.recipients === 1));
    assert.ok(list.body.data!.alerts.some((a) => a.id === "overdue-invoices"));
  });
});

describe("audit logs", () => {
  test("sensitive actions are logged with the acting Super Admin, and the log is read-only", async () => {
    const { GET } = await r("audit-logs");
    const res = await call<{ rows: { action: string; actorName: string; scope: string }[]; total: number }>(GET!, "/api/super-admin/audit-logs", { cookie: admin.cookie, query: { actor: "super_admin" } });
    assert.equal(res.status, 200);
    assert.ok(res.body.data!.total > 5);
    assert.ok(res.body.data!.rows.every((x) => x.actorName === "Test Super Admin" || x.actorName === "System"));
    const mod = await r("audit-logs");
    assert.deepEqual(Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(k)), ["GET"]);
    const m = await import("@/lib/db/models");
    const login = await m.PlatformAuditLog.findOne({ action: "auth.login", actorId: admin.userId }).lean();
    assert.ok(login, "sign-in is audited");
    assert.ok(login!.ip, "the client IP is recorded");
    // Secrets never land in the audit log.
    const all = JSON.stringify(await m.PlatformAuditLog.find().lean()) + JSON.stringify(await m.AuditLog.find({ actorType: "super_admin" }).lean());
    assert.doesNotMatch(all, /\$2[aby]\$|scrypt\$|"password"\s*:\s*"[^[]/);
  });

  test("filter by organization", async () => {
    const sunrise = await org("sunrise-hotel");
    const { GET } = await r("audit-logs");
    const res = await call<{ rows: { organizationId: string | null }[] }>(GET!, "/api/super-admin/audit-logs", { cookie: admin.cookie, query: { org: sunrise._id.toHexString() } });
    assert.ok(res.body.data!.rows.length > 0);
    assert.ok(res.body.data!.rows.every((x) => x.organizationId === sunrise._id.toHexString()));
  });
});

describe("platform settings, search, integrations", () => {
  test("settings are validated strictly, saved, and audited", async () => {
    const { GET, PUT } = await r("settings");
    const current = (await call<Record<string, Record<string, unknown>>>(GET!, "/api/super-admin/settings", { cookie: admin.cookie })).body.data!;
    const strip = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => !["_id", "id", "key", "createdAt", "updatedAt", "updatedBy"].includes(k)));
    const body = Object.fromEntries(["platform", "branding", "defaults", "notifications", "security", "config"].map((k) => [k, strip(current[k]!)]));
    (body.platform as Record<string, unknown>).supportEmail = "support@ringflow.example.com";
    const ok = await call(PUT!, "/api/super-admin/settings", { method: "PUT", cookie: admin.cookie, body });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const bad = await call(PUT!, "/api/super-admin/settings", { method: "PUT", cookie: admin.cookie, body: { ...body, security: { ...(body.security as object), sessionHours: 999 } } });
    assert.equal(bad.status, 400);
    const extra = await call(PUT!, "/api/super-admin/settings", { method: "PUT", cookie: admin.cookie, body: { ...body, mongodbUri: "mongodb://evil" } });
    assert.equal(extra.status, 400);
    const m = await import("@/lib/db/models");
    assert.equal((await m.PlatformSettings.findOne({ key: "platform" }).lean())?.platform?.supportEmail, "support@ringflow.example.com");
    const entry = await m.PlatformAuditLog.findOne({ action: "platform_settings.update" }).sort({ createdAt: -1 }).lean();
    assert.deepEqual((entry?.details as { changed: string[] }).changed, ["platform.supportEmail"]);
  });

  test("global search finds clients, users, leads, invoices and tickets, and treats input as text", async () => {
    const { GET } = await r("search");
    const res = await call<{ results: { type: string; title: string }[] }>(GET!, "/api/super-admin/search", { cookie: admin.cookie, query: { q: "green" } });
    assert.ok(res.body.data!.results.some((x) => x.type === "client" && x.title.startsWith("Green Valley")));
    const user = await call<{ results: { type: string }[] }>(GET!, "/api/super-admin/search", { cookie: admin.cookie, query: { q: "Amelia" } });
    assert.ok(user.body.data!.results.some((x) => x.type === "user"));
    const sa = await call<{ results: unknown[] }>(GET!, "/api/super-admin/search", { cookie: admin.cookie, query: { q: "Test Super Admin" } });
    assert.equal(sa.body.data!.results.length, 0, "Super Admin accounts aren't searchable");
    const regex = await call<{ results: unknown[] }>(GET!, "/api/super-admin/search", { cookie: admin.cookie, query: { q: ".*" } });
    assert.equal(regex.body.data!.results.length, 0);
    assert.equal((await call(GET!, "/api/super-admin/search", { cookie: admin.cookie, query: { q: "a" } })).status, 400);
  });

  test("integrations list never includes provider configuration or credentials", async () => {
    const m = await import("@/lib/db/models");
    const sunrise = await org("sunrise-hotel");
    await m.CallProviderAccount.updateOne({ organizationId: sunrise._id }, { $set: { publicConfig: { accountSid: "AC-should-not-leak" } } });
    const { getNativeDb } = await import("@/lib/db/connection");
    await (await getNativeDb()).collection("integration_credentials").insertOne({ organizationId: sunrise._id, providerKind: "call", providerAccountId: sunrise._id, secretName: "auth_token", secretCiphertext: "ciphertext-should-not-leak" });
    const { GET } = await r("integrations");
    const res = await call<{ rows: { status: string; isDemo: boolean }[] }>(GET!, "/api/super-admin/integrations", { cookie: admin.cookie });
    assert.equal(res.status, 200);
    assert.equal(res.body.data!.rows.length, 4);
    assert.ok(res.body.data!.rows.every((x) => x.isDemo && x.status !== "live"));
    assert.doesNotMatch(JSON.stringify(res.body), /should-not-leak|publicConfig|secret/i);
    const detail = await call((await r("clients/[id]")).GET!, "/x", { cookie: admin.cookie, params: { id: sunrise._id.toHexString() } });
    assert.doesNotMatch(JSON.stringify(detail.body), /should-not-leak|secretCiphertext/);
  });
});
