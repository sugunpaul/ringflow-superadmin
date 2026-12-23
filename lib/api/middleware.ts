import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { MongooseError, mongo } from "mongoose";
import { HttpError, forbidden, unauthenticated } from "@/lib/api/errors";
import { assertSameOrigin, requestMeta } from "@/lib/api/request";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { SESSION_COOKIE, resolveSession, type ResolvedSession } from "@/lib/auth/session";
import { DatabaseNotConfiguredError, connectDb } from "@/lib/db/connection";
import type { ObjectId } from "@/lib/db/ids";
import { Organization, OrganizationMember } from "@/lib/db/models";
import type { MemberRole, TenantPermission } from "@/lib/constants";
import type { Actor } from "@/lib/services/audit";

/**
 * Reusable authorization middleware. Every protected Route Handler runs
 * through `superAdminRoute` (or composes these functions itself); page
 * components use lib/auth/page.ts, which calls the same functions. Nothing
 * here reads a role, user id or organization id from the request body or
 * query: identity comes from the session cookie, roles from the database.
 */

export interface AuthContext {
  session: ResolvedSession;
  actor: Actor;
}

/** A verified Super Admin. Only `requireSuperAdmin` creates one. */
export interface SuperAdminContext extends AuthContext {
  readonly superAdmin: true;
}

export interface MembershipContext extends AuthContext {
  organizationId: ObjectId;
  role: MemberRole;
  permissions: readonly TenantPermission[];
}

/** 401 unless the request carries a valid, unexpired session for an active, verified account. */
export async function authenticateUser(req: NextRequest): Promise<AuthContext> {
  const session = await resolveSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) throw unauthenticated();
  const meta = requestMeta(req);
  return {
    session,
    actor: { userId: session.userId, email: session.user.email, fullName: session.user.fullName, ip: meta.ip, userAgent: meta.userAgent },
  };
}

/** 403 unless the authenticated user's server-side platformRole is super_admin. */
export function requireSuperAdmin(ctx: AuthContext): SuperAdminContext {
  if (ctx.session.user.platformRole !== "super_admin") throw forbidden("Super Admin access is required.");
  return { ...ctx, superAdmin: true };
}

/**
 * 403 unless the user is an ACTIVE member of the organization and the
 * organization isn't suspended. `organizationId` must come from the server
 * (the session's own memberships or a validated route lookup), never be
 * trusted as proof of access on its own: this function is that check.
 */
export async function requireOrganizationMembership(ctx: AuthContext, organizationId: ObjectId): Promise<MembershipContext> {
  await connectDb();
  const [member, org] = await Promise.all([
    OrganizationMember.findOne({ organizationId, userId: ctx.session.userId, status: "active" }, { role: 1, permissions: 1 }).lean(),
    Organization.findById(organizationId, { status: 1 }).lean(),
  ]);
  if (!member || !org) throw forbidden("You aren't a member of this organization.");
  if (org.status === "suspended") throw forbidden("This organization is suspended.");
  const role = member.role as MemberRole;
  const permissions = (role === "client_admin" ? ALL_TENANT_PERMISSIONS : member.permissions) as readonly TenantPermission[];
  return { ...ctx, organizationId, role, permissions };
}

/** 403 unless the user is an active Client Admin of the organization. */
export async function requireClientAdmin(ctx: AuthContext, organizationId: ObjectId): Promise<MembershipContext> {
  const m = await requireOrganizationMembership(ctx, organizationId);
  if (m.role !== "client_admin") throw forbidden("Client Admin access is required.");
  return m;
}

/** 403 unless the membership holds the permission (Client Admins hold every permission). */
export function requirePermission(m: MembershipContext, permission: TenantPermission): MembershipContext {
  if (m.role !== "client_admin" && !m.permissions.includes(permission)) throw forbidden(`The ${permission.replace(/_/g, " ")} permission is required.`);
  return m;
}

const ALL_TENANT_PERMISSIONS: readonly TenantPermission[] = [
  "view_calls",
  "manage_calls",
  "view_enquiries",
  "manage_enquiries",
  "view_whatsapp",
  "manage_whatsapp",
  "view_reports",
  "manage_team",
  "manage_workflows",
  "manage_integrations",
  "manage_billing",
];

// =============================================================================
// Route Handler wrappers
// =============================================================================

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

export function jsonOk(data: unknown, init?: { status?: number }): NextResponse {
  return NextResponse.json({ success: true, data }, { status: init?.status ?? 200, headers: NO_STORE });
}

export function jsonError(status: number, code: string, message: string, details?: unknown): NextResponse {
  const res = NextResponse.json({ success: false, error: { code, message, ...(details ? { details } : {}) } }, { status, headers: NO_STORE });
  const retry = (details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
  if (status === 429 && retry) res.headers.set("Retry-After", String(retry));
  return res;
}

/** Maps any thrown error to a response without leaking internals (stack traces, queries, driver messages). */
export function errorResponse(error: unknown, scope: string): NextResponse {
  if (error instanceof HttpError) return jsonError(error.status, error.code, error.message, error.details);
  if (error instanceof DatabaseNotConfiguredError) return jsonError(503, "not_configured", "The database isn't configured. Set MONGODB_URI.");
  if (error instanceof MongooseError && error.name === "ValidationError") {
    const fieldErrors = Object.fromEntries(Object.entries((error as unknown as { errors: Record<string, { message: string }> }).errors).map(([k, v]) => [k, v.message]));
    return jsonError(400, "validation_failed", "Some values aren't valid.", { fieldErrors });
  }
  if (error instanceof MongooseError && error.name === "CastError") return jsonError(400, "invalid_id", "That id isn't valid.");
  if (error instanceof mongo.MongoServerError) {
    if (error.code === 11000) return jsonError(409, "duplicate", "That already exists.");
    if (error.code === 121) return jsonError(422, "invalid_document", "Some values aren't valid for the database.");
  }
  console.error(`[api] ${scope} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : error);
  return jsonError(500, "internal", "Something went wrong. Please try again.");
}

type Params = Record<string, string | string[]>;
interface RouteArgs<P> {
  req: NextRequest;
  params: P;
}
type Result = NextResponse | Response | unknown;

interface RouteOptions {
  /** Per-user limit for this endpoint, e.g. { limit: 60, windowSeconds: 60 }. */
  rateLimit?: { limit: number; windowSeconds: number };
}

const DEFAULT_MUTATION_LIMIT = { limit: 120, windowSeconds: 60 };

/**
 * Wraps every Super Admin API endpoint:
 *   CSRF origin + JSON check (state-changing methods) → authenticateUser (401)
 *   → requireSuperAdmin (403) → per-user rate limit (state-changing methods)
 *   → handler → JSON envelope; errors mapped by errorResponse.
 */
export function superAdminRoute<P extends Params = Params>(
  handler: (args: RouteArgs<P> & { ctx: SuperAdminContext }) => Promise<Result>,
  options: RouteOptions = {},
) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const ctx = requireSuperAdmin(await authenticateUser(req));
      const limit = options.rateLimit ?? (req.method === "GET" ? null : DEFAULT_MUTATION_LIMIT);
      if (limit) await enforceRateLimit(`api:${req.nextUrl.pathname.split("/").slice(0, 4).join("/")}`, [ctx.session.user.id], limit.limit, limit.windowSeconds);
      const params = context?.params ? await context.params : ({} as P);
      const result = await handler({ req, params, ctx });
      return result instanceof Response ? result : jsonOk(result);
    } catch (error) {
      return errorResponse(error, `${req.method} ${req.nextUrl.pathname}`);
    }
  };
}

/** Unauthenticated endpoints (login, password reset, email verification): CSRF check and error mapping only. */
export function publicRoute<P extends Params = Params>(handler: (args: RouteArgs<P>) => Promise<Result>) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const params = context?.params ? await context.params : ({} as P);
      const result = await handler({ req, params });
      return result instanceof Response ? result : jsonOk(result);
    } catch (error) {
      return errorResponse(error, `${req.method} ${req.nextUrl.pathname}`);
    }
  };
}
