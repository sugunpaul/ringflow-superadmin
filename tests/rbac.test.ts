import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { after, before, describe, test } from "node:test";
import { call, seedDemoData, startDatabase, stopDatabase, superAdminSession, type Handler } from "./helpers";

/** Route files that are deliberately reachable without a session. */
const PUBLIC_ROUTES = new Set(["auth/login", "auth/logout", "auth/forgot-password", "auth/reset-password", "auth/verify-email", "auth/resend-verification"]);
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const SOME_ID = "65f000000000000000000001";

interface RouteCase {
  route: string;
  path: string;
  method: (typeof METHODS)[number];
  handler: Handler;
  hasId: boolean;
}

function routeFiles(): string[] {
  const root = join(process.cwd(), "app", "api", "super-admin");
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts") out.push(relative(root, dir).split(sep).join("/"));
    }
  };
  walk(root);
  return out.sort();
}

async function protectedCases(): Promise<RouteCase[]> {
  const cases: RouteCase[] = [];
  for (const route of routeFiles()) {
    if (PUBLIC_ROUTES.has(route)) continue;
    const mod = (await import(`@/app/api/super-admin/${route}/route`)) as Record<string, Handler>;
    for (const method of METHODS) {
      if (typeof mod[method] !== "function") continue;
      cases.push({ route, method, handler: mod[method], path: `/api/super-admin/${route.replace("[id]", SOME_ID)}`, hasId: route.includes("[id]") });
    }
  }
  return cases;
}

let cases: RouteCase[] = [];
let superAdmin: Awaited<ReturnType<typeof superAdminSession>>;
let clientAdminCookie = "";

before(async () => {
  await startDatabase();
  await seedDemoData();
  cases = await protectedCases();
  superAdmin = await superAdminSession();
  // A real, verified Client Admin with a valid session (as if one had been issued to them):
  // authenticated, but not a Super Admin.
  const { User } = await import("@/lib/db/models");
  const { createSession } = await import("@/lib/auth/session");
  const clientAdmin = await User.findOne({ email: "sunrise.admin@example.com" }).lean();
  const { token } = await createSession(clientAdmin!._id, { ip: null, userAgent: null });
  clientAdminCookie = `rf_sa_session=${token}`;
});
after(stopDatabase);

describe("every Super Admin endpoint", () => {
  test("covers the whole API surface", () => {
    assert.ok(cases.length >= 45, `found ${cases.length} protected handlers`);
  });

  test("returns 401 without a session", async () => {
    for (const c of cases) {
      const res = await call(c.handler, c.path, { method: c.method, params: { id: SOME_ID }, body: {} });
      assert.equal(res.status, 401, `${c.method} ${c.route} → ${res.status}`);
      assert.equal(res.body.error?.code, "unauthenticated");
    }
  });

  test("returns 403 for an authenticated user who isn't a Super Admin", async () => {
    for (const c of cases) {
      const res = await call(c.handler, c.path, { method: c.method, params: { id: SOME_ID }, cookie: clientAdminCookie, body: {} });
      assert.equal(res.status, 403, `${c.method} ${c.route} → ${res.status}`);
      assert.equal(res.body.error?.code, "forbidden");
    }
  });

  test("refuses cross-site state-changing requests (CSRF), even with a valid Super Admin cookie", async () => {
    for (const c of cases.filter((x) => x.method !== "GET")) {
      const res = await call(c.handler, c.path, { method: c.method, params: { id: SOME_ID }, cookie: superAdmin.cookie, origin: "https://evil.example", body: {} });
      assert.equal(res.status, 403, `${c.method} ${c.route} → ${res.status}`);
      const nonJson = await call(c.handler, c.path, { method: c.method, params: { id: SOME_ID }, cookie: superAdmin.cookie, contentType: "text/plain", rawBody: "a=1" });
      assert.equal(nonJson.status, 415, `${c.method} ${c.route} (form post) → ${nonJson.status}`);
    }
  });

  test("rejects malformed ObjectIds with 400 and unknown ids with 404", async () => {
    for (const c of cases.filter((x) => x.hasId)) {
      const bad = await call(c.handler, c.path.replace(SOME_ID, "not-an-id"), { method: c.method, params: { id: "not-an-id" }, cookie: superAdmin.cookie, body: {} });
      assert.equal(bad.status, 400, `${c.method} ${c.route} bad id → ${bad.status}`);
      assert.equal(bad.body.error?.code, "invalid_id");
      const injection = await call(c.handler, c.path, { method: c.method, params: { id: '{"$ne":null}' }, cookie: superAdmin.cookie, body: {} });
      assert.equal(injection.status, 400, `${c.method} ${c.route} operator id → ${injection.status}`);
    }
    for (const c of cases.filter((x) => x.hasId && x.method === "GET")) {
      const missing = await call(c.handler, c.path, { method: "GET", params: { id: SOME_ID }, cookie: superAdmin.cookie });
      assert.equal(missing.status, 404, `GET ${c.route} unknown id → ${missing.status}`);
    }
  });

  test("never returns stack traces or driver messages", async () => {
    for (const c of cases.filter((x) => x.method !== "GET")) {
      const res = await call(c.handler, c.path, { method: c.method, params: { id: SOME_ID }, cookie: superAdmin.cookie, rawBody: "{not json" });
      assert.ok(res.status >= 400 && res.status < 500, `${c.method} ${c.route} → ${res.status}`);
      assert.doesNotMatch(JSON.stringify(res.body), /at \w+ \(|MongoServerError|node_modules/);
    }
  });
});

describe("privilege escalation", () => {
  test("request bodies can't carry roles, organization ids for scoping, or operators", async () => {
    const clients = (await import("@/app/api/super-admin/clients/route")) as unknown as Record<string, Handler>;
    const { SubscriptionPlan } = await import("@/lib/db/models");
    const plan = await SubscriptionPlan.findOne({ code: "starter" }).lean();
    const base = { organizationName: "Escalation Test Ltd", contactName: "Eve", contactEmail: "eve@escalation.example.com", planId: plan!._id.toHexString() };
    for (const extra of [{ platformRole: "super_admin" }, { role: "super_admin" }, { isSample: true }, { organizationId: SOME_ID }, { status: "active" }]) {
      const res = await call(clients.POST!, "/api/super-admin/clients", { method: "POST", cookie: superAdmin.cookie, body: { ...base, ...extra } });
      assert.equal(res.status, 400, `extra field ${Object.keys(extra)[0]} → ${res.status}`);
    }
    const op = await call(clients.POST!, "/api/super-admin/clients", { method: "POST", cookie: superAdmin.cookie, body: { ...base, contactEmail: { $gt: "" } } });
    assert.equal(op.status, 400);
    const { Organization } = await import("@/lib/db/models");
    assert.equal(await Organization.countDocuments({ name: "Escalation Test Ltd" }), 0);
  });

  test("a Super Admin can't be made the Client Admin of a new client (no shared identities)", async () => {
    const clients = (await import("@/app/api/super-admin/clients/route")) as unknown as Record<string, Handler>;
    const { SubscriptionPlan } = await import("@/lib/db/models");
    const plan = await SubscriptionPlan.findOne({ code: "starter" }).lean();
    const res = await call(clients.POST!, "/api/super-admin/clients", {
      method: "POST",
      cookie: superAdmin.cookie,
      body: { organizationName: "Shared Identity Ltd", contactName: "Admin", contactEmail: superAdmin.email, planId: plan!._id.toHexString() },
    });
    assert.equal(res.status, 409);
  });
});

describe("tenant middleware (requireOrganizationMembership, requireClientAdmin, requirePermission)", () => {
  async function ctxFor(email: string) {
    const { User } = await import("@/lib/db/models");
    const { createSession, resolveSession } = await import("@/lib/auth/session");
    const user = await User.findOne({ email }).lean();
    const { token } = await createSession(user!._id, { ip: null, userAgent: null });
    const session = (await resolveSession(token))!;
    return { session, actor: { userId: session.userId, email, fullName: session.user.fullName, ip: null, userAgent: null } };
  }
  async function org(slug: string) {
    const { Organization } = await import("@/lib/db/models");
    return (await Organization.findOne({ slug }).lean())!;
  }

  test("members reach their own organization only; the other demo organization is refused", async () => {
    const { requireOrganizationMembership, requireClientAdmin } = await import("@/lib/api/middleware");
    const sunrise = await org("sunrise-hotel");
    const greenValley = await org("green-valley-resorts");
    const sunriseAdmin = await ctxFor("sunrise.admin@example.com");
    const gvAdmin = await ctxFor("greenvalley.admin@example.com");

    assert.equal((await requireClientAdmin(sunriseAdmin, sunrise._id)).role, "client_admin");
    assert.equal((await requireClientAdmin(gvAdmin, greenValley._id)).role, "client_admin");
    await assert.rejects(requireOrganizationMembership(sunriseAdmin, greenValley._id), { status: 403 });
    await assert.rejects(requireOrganizationMembership(gvAdmin, sunrise._id), { status: 403 });
    // A Super Admin is not implicitly a member of any client organization.
    const sa = await ctxFor(superAdmin.email);
    await assert.rejects(requireOrganizationMembership(sa, sunrise._id), { status: 403 });
  });

  test("staff need the specific permission; only Client Admins pass requireClientAdmin", async () => {
    const { requireOrganizationMembership, requireClientAdmin, requirePermission } = await import("@/lib/api/middleware");
    const sunrise = await org("sunrise-hotel");
    const frontDesk = await ctxFor("sunrise.frontdesk@example.com");
    const m = await requireOrganizationMembership(frontDesk, sunrise._id);
    assert.equal(m.role, "client_staff");
    assert.doesNotThrow(() => requirePermission(m, "view_calls"));
    assert.throws(() => requirePermission(m, "manage_billing"), { status: 403 });
    assert.throws(() => requirePermission(m, "manage_team"), { status: 403 });
    await assert.rejects(requireClientAdmin(frontDesk, sunrise._id), { status: 403 });
    const admin = await requireClientAdmin(await ctxFor("sunrise.admin@example.com"), sunrise._id);
    assert.doesNotThrow(() => requirePermission(admin, "manage_billing"));
  });

  test("a suspended organization refuses even its own Client Admin; reactivation restores access", async () => {
    const { requireClientAdmin } = await import("@/lib/api/middleware");
    const statusRoute = (await import("@/app/api/super-admin/clients/[id]/status/route")) as unknown as Record<string, Handler>;
    const gv = await org("green-valley-resorts");
    const id = gv._id.toHexString();
    const gvAdmin = await ctxFor("greenvalley.admin@example.com");
    const suspend = await call(statusRoute.POST!, `/api/super-admin/clients/${id}/status`, { method: "POST", cookie: superAdmin.cookie, params: { id }, body: { action: "suspend", reason: "Unpaid invoice (test)" } });
    assert.equal(suspend.status, 200);
    await assert.rejects(requireClientAdmin(gvAdmin, gv._id), { status: 403 });
    const activate = await call(statusRoute.POST!, `/api/super-admin/clients/${id}/status`, { method: "POST", cookie: superAdmin.cookie, params: { id }, body: { action: "activate" } });
    assert.equal(activate.status, 200);
    assert.equal((await requireClientAdmin(gvAdmin, gv._id)).role, "client_admin");
  });
});
