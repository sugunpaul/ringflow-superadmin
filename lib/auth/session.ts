import "server-only";

import { connectDb } from "@/lib/db/connection";
import { ObjectId } from "@/lib/db/ids";
import { AdminSession, User } from "@/lib/db/models";
import { serverEnv } from "@/lib/env.server";
import { generateToken, hashToken } from "@/lib/auth/crypto";
import { getPlatformSettings } from "@/lib/services/settings";
import type { PlatformRole } from "@/lib/constants";

/**
 * Super Admin sessions: an opaque random token in an HttpOnly cookie, stored
 * hashed in `super_admin_sessions`. Server-side sessions (not JWTs) so logout,
 * password resets and account disabling take effect immediately.
 *
 * Expiry: absolute (security.sessionHours) and idle (security.idleTimeoutMinutes),
 * both from platform settings. The role is re-read from the database on every
 * request; nothing about the user is trusted from the cookie or the client.
 */

/** Separate from Phase 1's `rf_session` / `rf_ws_session` (all apps share localhost in development). */
export const SESSION_COOKIE = "rf_sa_session";
const TOUCH_EVERY_MS = 5 * 60_000;

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  platformRole: PlatformRole | null;
}

export interface ResolvedSession {
  sessionId: ObjectId;
  userId: ObjectId;
  user: SessionUser;
  expiresAt: Date;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: serverEnv.isProduction,
    // Strict: the cookie is never sent on cross-site requests (first line of CSRF defence).
    sameSite: "strict" as const,
    path: "/",
    expires,
  };
}

export async function createSession(userId: ObjectId, meta: RequestMeta): Promise<{ token: string; expiresAt: Date }> {
  await connectDb();
  const { security } = await getPlatformSettings();
  const token = generateToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + security.sessionHours * 3_600_000);
  await AdminSession.create({
    tokenHash: hashToken(token),
    userId,
    expiresAt,
    lastSeenAt: now,
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  return { token, expiresAt };
}

/**
 * The session for a cookie token, or null when missing, expired, idle too
 * long, or the account is no longer an active, verified Super Admin.
 */
export async function resolveSession(token: string | undefined | null): Promise<ResolvedSession | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  await connectDb();
  const now = new Date();
  const session = await AdminSession.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: now } }).lean();
  if (!session) return null;

  const { security } = await getPlatformSettings();
  if (now.getTime() - session.lastSeenAt.getTime() > security.idleTimeoutMinutes * 60_000) {
    await AdminSession.deleteOne({ _id: session._id });
    return null;
  }

  const user = await User.findById(session.userId, { email: 1, fullName: 1, platformRole: 1, platformStatus: 1, emailVerifiedAt: 1 }).lean();
  if (!user || user.platformStatus === "disabled" || !user.emailVerifiedAt) return null;

  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await AdminSession.updateOne({ _id: session._id }, { $set: { lastSeenAt: now } });
  }
  return {
    sessionId: session._id,
    userId: user._id,
    expiresAt: session.expiresAt,
    user: { id: user._id.toHexString(), email: user.email, fullName: user.fullName, platformRole: (user.platformRole as PlatformRole | null | undefined) ?? null },
  };
}

export async function destroySession(token: string | undefined | null): Promise<void> {
  if (!token || token.length > 100) return;
  await connectDb();
  await AdminSession.deleteOne({ tokenHash: hashToken(token) });
}

/** Signs the user out everywhere (password reset, password change, account disabled). */
export async function destroyAllSessions(userId: ObjectId, exceptSessionId?: ObjectId): Promise<void> {
  await connectDb();
  await AdminSession.deleteMany({ userId, ...(exceptSessionId ? { _id: { $ne: exceptSessionId } } : {}) });
}
