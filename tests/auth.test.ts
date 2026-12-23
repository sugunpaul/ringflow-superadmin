import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  DEMO_PASSWORD,
  TEST_PASSWORD,
  call,
  cookieFrom,
  createVerifiedSuperAdmin,
  freshIp,
  loginAs,
  seedDemoData,
  startDatabase,
  stopDatabase,
  type Handler,
} from "./helpers";

before(async () => {
  await startDatabase();
  await seedDemoData();
});
after(stopDatabase);

const route = async (path: string) => (await import(`@/app/api/super-admin/${path}/route`)) as Record<string, Handler>;

describe("login", () => {
  test("a verified Super Admin signs in and gets an HttpOnly, SameSite=Strict session cookie", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const { POST } = await route("auth/login");
    const res = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    const cookie = res.setCookie ?? "";
    assert.match(cookie, /^rf_sa_session=[A-Za-z0-9_-]{40,}/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Expires=/i);
    assert.doesNotMatch(JSON.stringify(res.body), /passwordHash|\$2[aby]\$/);

    const { AdminSession } = await import("@/lib/db/models");
    const token = cookieFrom(cookie).split("=")[1]!;
    // Only the SHA-256 hash of the token is stored.
    assert.equal(await AdminSession.countDocuments({ tokenHash: token }), 0);
    const { hashToken } = await import("@/lib/auth/crypto");
    assert.equal(await AdminSession.countDocuments({ tokenHash: hashToken(token) }), 1);
  });

  test("a wrong password, an unknown email and a non-admin account all get the same 401", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const { POST } = await route("auth/login");
    const wrong = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: "Not-The-Password-1" }, ip: freshIp() });
    const unknown = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email: "nobody@ringflow.test", password: TEST_PASSWORD }, ip: freshIp() });
    // A real Client Admin from the demo seed, with their real password.
    const client = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email: "sunrise.admin@example.com", password: DEMO_PASSWORD }, ip: freshIp() });
    for (const r of [wrong, unknown, client]) {
      assert.equal(r.status, 401);
      assert.equal(r.body.error?.code, "invalid_credentials");
      assert.equal(r.setCookie, null);
    }
    assert.equal(wrong.body.error?.message, unknown.body.error?.message);
    assert.equal(wrong.body.error?.message, client.body.error?.message);
  });

  test("a regular user with a bcrypt password still can't sign in: the role comes from the database", async () => {
    const { User } = await import("@/lib/db/models");
    const { hashPassword } = await import("@/lib/auth/crypto");
    await User.create({ email: "regular.user@ringflow.test", passwordHash: await hashPassword(TEST_PASSWORD), fullName: "Regular", businessName: "Acme", emailVerifiedAt: new Date() });
    const { POST } = await route("auth/login");
    const res = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email: "regular.user@ringflow.test", password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(res.status, 401);
  });

  test("a role sent by the client is rejected, not trusted", async () => {
    const { POST } = await route("auth/login");
    const res = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email: "regular.user@ringflow.test", password: TEST_PASSWORD, platformRole: "super_admin" }, ip: freshIp() });
    assert.equal(res.status, 400);
    assert.equal(res.body.error?.code, "validation_failed");
  });

  test("NoSQL operator payloads are rejected before reaching the database", async () => {
    const { POST } = await route("auth/login");
    const res = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email: { $gt: "" }, password: { $ne: null } }, ip: freshIp() });
    assert.equal(res.status, 400);
    const nested = await call(POST!, "/api/super-admin/auth/login", { method: "POST", rawBody: '{"email":"a@b.co","password":"x","x":{"$where":"sleep(1000)"}}', ip: freshIp() });
    assert.equal(nested.status, 400);
  });

  test("an unverified Super Admin can't sign in until the email link is used", async () => {
    const { createSuperAdmin } = await import("@/lib/services/auth");
    const email = "unverified.admin@ringflow.test";
    const { verificationLink } = await createSuperAdmin({ email, fullName: "Unverified", password: TEST_PASSWORD, verified: false });
    assert.ok(verificationLink);
    const { POST } = await route("auth/login");
    const blocked = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error?.code, "email_unverified");

    const token = new URL(verificationLink).searchParams.get("token")!;
    const verify = await route("auth/verify-email");
    const ok = await call(verify.POST!, "/api/super-admin/auth/verify-email", { method: "POST", body: { token }, ip: freshIp() });
    assert.equal(ok.status, 200);
    const reused = await call(verify.POST!, "/api/super-admin/auth/verify-email", { method: "POST", body: { token }, ip: freshIp() });
    assert.equal(reused.status, 410, "verification links are single use");

    const allowed = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(allowed.status, 200);
  });

  test("a disabled Super Admin is refused", async () => {
    const { email, userId } = await createVerifiedSuperAdmin();
    const { User } = await import("@/lib/db/models");
    await User.updateOne({ _id: userId }, { $set: { platformStatus: "disabled" } });
    const { POST } = await route("auth/login");
    const res = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(res.status, 403);
    assert.equal(res.body.error?.code, "account_disabled");
  });

  test("repeated failures are rate limited (429 with Retry-After)", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const { POST } = await route("auth/login");
    const statuses: number[] = [];
    let last;
    for (let i = 0; i < 12; i++) {
      last = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: `Wrong-password-${i}` }, ip: freshIp() });
      statuses.push(last.status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.equal(statuses[10], 429);
    assert.ok(Number(last!.headers.get("retry-after")) > 0);
    // Even the right password is refused while limited (per-email limit, from a new IP).
    const right = await call(POST!, "/api/super-admin/auth/login", { method: "POST", body: { email, password: TEST_PASSWORD }, ip: freshIp() });
    assert.equal(right.status, 429);
  });
});

describe("session lifecycle", () => {
  test("/me works with the cookie, and returns 401 without it or with a forged one", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const cookie = await loginAs(email);
    const { GET } = await route("auth/me");
    const me = await call<{ user: { email: string; platformRole: string } }>(GET!, "/api/super-admin/auth/me", { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.data?.user.email, email);
    assert.equal(me.body.data?.user.platformRole, "super_admin");
    assert.equal((await call(GET!, "/api/super-admin/auth/me")).status, 401);
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: "rf_sa_session=forged-token-forged-token-forged-token-x" })).status, 401);
    assert.match(me.headers.get("cache-control") ?? "", /no-store/);
  });

  test("logout deletes the session and clears the cookie", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const cookie = await loginAs(email);
    const { POST } = await route("auth/logout");
    const out = await call(POST!, "/api/super-admin/auth/logout", { method: "POST", cookie });
    assert.equal(out.status, 200);
    assert.match(out.setCookie ?? "", /rf_sa_session=;/);
    assert.match(out.setCookie ?? "", /Expires=Thu, 01 Jan 1970/i);
    const { GET } = await route("auth/me");
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie })).status, 401, "the old cookie no longer works");
  });

  test("expired and idle sessions are refused", async () => {
    const { email, userId } = await createVerifiedSuperAdmin();
    const { AdminSession } = await import("@/lib/db/models");
    const { GET } = await route("auth/me");

    const expired = await loginAs(email);
    await AdminSession.updateMany({ userId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: expired })).status, 401);

    const idle = await loginAs(email);
    await AdminSession.updateMany({ userId, expiresAt: { $gt: new Date() } }, { $set: { lastSeenAt: new Date(Date.now() - 2 * 3_600_000) } });
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: idle })).status, 401);
  });

  test("removing the role in the database takes effect on the next request (403)", async () => {
    const { email, userId } = await createVerifiedSuperAdmin();
    const cookie = await loginAs(email);
    const { User } = await import("@/lib/db/models");
    await User.updateOne({ _id: userId }, { $unset: { platformRole: 1 } });
    const { GET } = await route("auth/me");
    const res = await call(GET!, "/api/super-admin/auth/me", { cookie });
    assert.equal(res.status, 403);
    assert.equal(res.body.error?.code, "forbidden");
  });
});

describe("password reset and change", () => {
  test("forgot-password answers the same for unknown and real accounts, and the link resets the password once", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const oldCookie = await loginAs(email);
    const { devOutbox } = await import("@/lib/mail");
    const forgot = await route("auth/forgot-password");
    const unknown = await call(forgot.POST!, "/api/super-admin/auth/forgot-password", { method: "POST", body: { email: "ghost@ringflow.test" }, ip: freshIp() });
    const before = devOutbox().length;
    const real = await call(forgot.POST!, "/api/super-admin/auth/forgot-password", { method: "POST", body: { email }, ip: freshIp() });
    assert.equal(unknown.status, 200);
    assert.deepEqual(unknown.body, real.body);
    const mail = devOutbox().slice(before).find((m) => m.to === email && m.kind === "reset_password");
    assert.ok(mail, "a reset email was queued");
    const token = new URL(mail.link).searchParams.get("token")!;

    const reset = await route("auth/reset-password");
    const weak = await call(reset.POST!, "/api/super-admin/auth/reset-password", { method: "POST", body: { token, password: "short1", confirmPassword: "short1" }, ip: freshIp() });
    assert.equal(weak.status, 400);
    const ok = await call(reset.POST!, "/api/super-admin/auth/reset-password", { method: "POST", body: { token, password: "Brand-New-Password-77", confirmPassword: "Brand-New-Password-77" }, ip: freshIp() });
    assert.equal(ok.status, 200);
    const again = await call(reset.POST!, "/api/super-admin/auth/reset-password", { method: "POST", body: { token, password: "Another-Password-88", confirmPassword: "Another-Password-88" }, ip: freshIp() });
    assert.equal(again.status, 410, "reset links are single use");

    const { GET } = await route("auth/me");
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: oldCookie })).status, 401, "existing sessions are signed out");
    await loginAs(email, "Brand-New-Password-77");
    await assert.rejects(loginAs(email, TEST_PASSWORD));
  });

  test("change-password needs the current password and signs out other sessions only", async () => {
    const { email } = await createVerifiedSuperAdmin();
    const current = await loginAs(email);
    const other = await loginAs(email);
    const { POST } = await route("auth/change-password");
    const bad = await call(POST!, "/api/super-admin/auth/change-password", { method: "POST", cookie: current, body: { currentPassword: "Wrong-Password-11", password: "Changed-Password-99", confirmPassword: "Changed-Password-99" } });
    assert.equal(bad.status, 400);
    const ok = await call(POST!, "/api/super-admin/auth/change-password", { method: "POST", cookie: current, body: { currentPassword: TEST_PASSWORD, password: "Changed-Password-99", confirmPassword: "Changed-Password-99" } });
    assert.equal(ok.status, 200);
    const { GET } = await route("auth/me");
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: current })).status, 200);
    assert.equal((await call(GET!, "/api/super-admin/auth/me", { cookie: other })).status, 401);
  });
});

describe("Super Admin creation", () => {
  test("there is no API that creates Super Admins or sets platformRole", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name === "route.ts") files.push(full);
      }
    };
    walk(join(process.cwd(), "app", "api"));
    assert.ok(files.length > 20);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      assert.doesNotMatch(src, /createSuperAdmin|platformRole/, `${f} must not create admins or touch platformRole`);
    }
  });

  test("createSuperAdmin refuses an email that already belongs to a client user", async () => {
    const { createSuperAdmin } = await import("@/lib/services/auth");
    await assert.rejects(createSuperAdmin({ email: "sunrise.admin@example.com", fullName: "Hijack", password: TEST_PASSWORD, verified: true }), /existing RingFlow user/);
    const { User } = await import("@/lib/db/models");
    const u = await User.findOne({ email: "sunrise.admin@example.com" }).lean();
    assert.equal(u?.platformRole, undefined);
  });
});
