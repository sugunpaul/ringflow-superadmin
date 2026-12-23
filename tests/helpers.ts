/**
 * Test harness. Starts a throwaway single-node MongoDB replica set (so
 * transactions run for real), points the app at it, and calls the real Route
 * Handlers with NextRequest objects: the same code path as production, minus
 * the HTTP server. Nothing here touches .env.local or a real database.
 */
import { randomBytes } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { NextRequest } from "next/server";

export const APP_URL = "http://localhost:3002";
export const TEST_PASSWORD = "Correct-Horse-42-Battery";
export const DEMO_PASSWORD = "Demo-Client-Password-2026";

let replSet: MongoMemoryReplSet | null = null;

export async function startDatabase(): Promise<void> {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await replSet.waitUntilRunning();
  Object.assign(process.env, {
    MONGODB_URI: replSet.getUri(),
    MONGODB_DB: `ringflow_test_${randomBytes(3).toString("hex")}`,
    NODE_ENV: "test",
    APP_URL,
    WORKSPACE_URL: "http://localhost:3001",
    EMAIL_SERVER: "",
    TRUST_PROXY: "0",
  });
}

export async function stopDatabase(): Promise<void> {
  const { disconnectDb } = await import("@/lib/db/connection");
  await disconnectDb();
  await replSet?.stop();
  replSet = null;
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export interface CallOptions {
  method?: string;
  body?: unknown;
  /** Raw body (overrides `body`). */
  rawBody?: string;
  cookie?: string | null;
  params?: Record<string, string>;
  query?: Record<string, string>;
  /** Defaults to the app origin for unsafe methods; pass null to omit. */
  origin?: string | null;
  contentType?: string | null;
  ip?: string;
  headers?: Record<string, string>;
}

export interface CallResult<T = unknown> {
  status: number;
  body: { success: boolean; data?: T; error?: { code: string; message: string; details?: Record<string, unknown> } };
  headers: Headers;
  setCookie: string | null;
}

let ipCounter = 1;
/** A fresh client IP, so per-IP rate limits in one test don't leak into another. */
export function freshIp(): string {
  ipCounter++;
  return `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

export async function call<T = unknown>(handler: Handler, path: string, options: CallOptions = {}): Promise<CallResult<T>> {
  const method = options.method ?? "GET";
  const url = new URL(path, APP_URL);
  for (const [k, v] of Object.entries(options.query ?? {})) url.searchParams.set(k, v);
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(method);
  const headers = new Headers(options.headers);
  headers.set("x-forwarded-for", options.ip ?? "10.255.0.1");
  headers.set("user-agent", "ringflow-tests");
  if (options.cookie) headers.set("cookie", options.cookie);
  if (unsafe && options.origin !== null) headers.set("origin", options.origin ?? APP_URL);
  if (unsafe && options.contentType !== null) headers.set("content-type", options.contentType ?? "application/json");
  const body = unsafe ? (options.rawBody ?? JSON.stringify(options.body ?? {})) : undefined;
  const req = new NextRequest(url, { method, headers, body });
  const res = await handler(req, { params: Promise.resolve(options.params ?? {}) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : {}, headers: res.headers, setCookie: res.headers.get("set-cookie") };
}

export function cookieFrom(setCookie: string | null): string {
  const pair = setCookie?.split(";")[0];
  if (!pair || !pair.startsWith("rf_sa_session=") || pair === "rf_sa_session=") throw new Error(`no session cookie in: ${setCookie}`);
  return pair;
}

/** Creates a verified Super Admin through the same service the setup script uses. */
export async function createVerifiedSuperAdmin(email = `admin.${randomBytes(4).toString("hex")}@ringflow.test`) {
  const { createSuperAdmin } = await import("@/lib/services/auth");
  const { userId } = await createSuperAdmin({ email, fullName: "Test Super Admin", password: TEST_PASSWORD, verified: true });
  return { email, userId };
}

export async function loginAs(email: string, password = TEST_PASSWORD): Promise<string> {
  const { POST } = await import("@/app/api/super-admin/auth/login/route");
  const res = await call(POST as Handler, "/api/super-admin/auth/login", { method: "POST", body: { email, password }, ip: freshIp() });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return cookieFrom(res.setCookie);
}

/** A verified Super Admin, signed in. */
export async function superAdminSession() {
  const admin = await createVerifiedSuperAdmin();
  return { ...admin, cookie: await loginAs(admin.email) };
}

export async function seedDemoData() {
  const { seedDemo } = await import("@/scripts/demo/seed");
  return seedDemo({ password: DEMO_PASSWORD });
}

export type { Handler };
