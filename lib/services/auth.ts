import "server-only";

import { HttpError, badRequest, conflict, unprocessable } from "@/lib/api/errors";
import { generateToken, getDummyHash, hashPassword, hashToken, verifyPassword } from "@/lib/auth/crypto";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { createSession, destroyAllSessions, type RequestMeta } from "@/lib/auth/session";
import { connectDb } from "@/lib/db/connection";
import type { ObjectId } from "@/lib/db/ids";
import { EmailVerificationToken, PasswordResetToken, User } from "@/lib/db/models";
import { serverEnv } from "@/lib/env.server";
import { sendEmail } from "@/lib/mail";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { getPlatformSettings } from "@/lib/services/settings";

const RESET_MINUTES = 60;
const VERIFY_MINUTES = 24 * 60;
const GENERIC_LOGIN_ERROR = "That email and password don't match a Super Admin account.";

const actorFromUser = (u: { _id: ObjectId; email: string; fullName: string }, meta: RequestMeta): Actor => ({
  userId: u._id,
  email: u.email,
  fullName: u.fullName,
  ip: meta.ip,
  userAgent: meta.userAgent,
});

function link(path: string, token: string) {
  return `${serverEnv.appUrl}${path}?token=${encodeURIComponent(token)}`;
}

async function checkPasswordPolicy(password: string, emailAddress: string) {
  const { security } = await getPlatformSettings();
  if (password.length < security.passwordMinLength) {
    throw new HttpError(400, "validation_failed", "Please correct the highlighted fields.", {
      fieldErrors: { password: `Use at least ${security.passwordMinLength} characters.` },
    });
  }
  if (password.toLowerCase().includes(emailAddress.split("@")[0]!.toLowerCase())) {
    throw new HttpError(400, "validation_failed", "Please correct the highlighted fields.", { fieldErrors: { password: "Don't include your email name in the password." } });
  }
}

// --- Login / logout ------------------------------------------------------------------------

export async function login(input: { email: string; password: string }, meta: RequestMeta): Promise<{ token: string; expiresAt: Date; user: { id: string; email: string; fullName: string } }> {
  await connectDb();
  const { security } = await getPlatformSettings();
  // Per IP and per account, so neither password spraying nor targeted guessing gets far.
  await enforceRateLimit("login", [`ip:${meta.ip ?? "unknown"}`, `email:${input.email}`], security.maxLoginAttempts, 15 * 60);

  const user = await User.findOne({ email: input.email }).select("+passwordHash").lean();
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
  // A non-admin account gets exactly the same answer as a wrong password.
  if (!user || !ok || user.platformRole !== "super_admin") {
    if (user?.platformRole === "super_admin") {
      await recordAudit(null, { action: "auth.login_failed", entityType: "users", entityId: user._id, summary: `Failed Super Admin sign-in for ${user.email}`, details: { ip: meta.ip } });
    }
    throw new HttpError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
  }
  if (user.platformStatus === "disabled") throw new HttpError(403, "account_disabled", "This Super Admin account is disabled.");
  if (!user.emailVerifiedAt) {
    throw new HttpError(403, "email_unverified", "Verify your email address before signing in. We can send you a new verification link.", { email: user.email });
  }

  const session = await createSession(user._id, meta);
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await recordAudit(actorFromUser(user, meta), { action: "auth.login", entityType: "users", entityId: user._id, summary: "Super Admin signed in" });
  return { ...session, user: { id: user._id.toHexString(), email: user.email, fullName: user.fullName } };
}

export async function recordLogout(actor: Actor): Promise<void> {
  await recordAudit(actor, { action: "auth.logout", entityType: "users", entityId: actor.userId, summary: "Super Admin signed out" });
}

// --- Password reset --------------------------------------------------------------------------

/** Always resolves the same way, so the form can't be used to discover accounts. */
export async function requestPasswordReset(emailAddress: string, meta: RequestMeta): Promise<void> {
  await connectDb();
  await enforceRateLimit("forgot", [`ip:${meta.ip ?? "unknown"}`, `email:${emailAddress}`], 5, 15 * 60);
  const user = await User.findOne({ email: emailAddress, platformRole: "super_admin" }).lean();
  if (!user || user.platformStatus === "disabled") return;
  const now = new Date();
  // Earlier unused links stop working.
  await PasswordResetToken.updateMany({ userId: user._id, usedAt: null }, { $set: { usedAt: now } });
  const token = generateToken();
  await PasswordResetToken.create({ tokenHash: hashToken(token), userId: user._id, expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000), usedAt: null, requestedIp: meta.ip });
  await sendEmail("reset_password", { email: user.email, name: user.fullName }, link("/super-admin/reset-password", token));
  await recordAudit(actorFromUser(user, meta), { action: "auth.password_reset_requested", entityType: "users", entityId: user._id, summary: "Password reset link requested" });
}

export async function resetPassword(input: { token: string; password: string }, meta: RequestMeta): Promise<void> {
  await connectDb();
  await enforceRateLimit("reset", [`ip:${meta.ip ?? "unknown"}`], 10, 15 * 60);
  const tokenHash = hashToken(input.token);
  const pending = await PasswordResetToken.findOne({ tokenHash, usedAt: null, expiresAt: { $gt: new Date() } }).lean();
  if (!pending) throw new HttpError(410, "link_expired", "This link has expired or was already used. Request a new one.");
  const user = await User.findOne({ _id: pending.userId, platformRole: "super_admin" }).lean();
  if (!user) throw new HttpError(410, "link_expired", "This link has expired or was already used. Request a new one.");
  await checkPasswordPolicy(input.password, user.email);

  // Consume atomically: the same link can't be used twice, even concurrently.
  const used = await PasswordResetToken.findOneAndUpdate({ _id: pending._id, usedAt: null }, { $set: { usedAt: new Date() } }).lean();
  if (!used) throw new HttpError(410, "link_expired", "This link has expired or was already used. Request a new one.");

  const now = new Date();
  // The link proves control of the mailbox, so it also verifies the address.
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(input.password), passwordChangedAt: now }, $max: { emailVerifiedAt: now } });
  await destroyAllSessions(user._id);
  await recordAudit(actorFromUser(user, meta), { action: "auth.password_reset", entityType: "users", entityId: user._id, summary: "Password reset with an email link; all sessions signed out" });
}

export async function changePassword(actor: Actor, sessionId: ObjectId, input: { currentPassword: string; password: string }): Promise<void> {
  await connectDb();
  await enforceRateLimit("change-password", [`user:${actor.userId.toHexString()}`], 5, 15 * 60);
  const user = await User.findById(actor.userId).select("+passwordHash").lean();
  if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new HttpError(400, "validation_failed", "Please correct the highlighted fields.", { fieldErrors: { currentPassword: "That isn't your current password." } });
  }
  if (input.currentPassword === input.password) throw badRequest("Choose a password you haven't used here before.");
  await checkPasswordPolicy(input.password, user.email);
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(input.password), passwordChangedAt: new Date() } });
  await destroyAllSessions(user._id, sessionId);
  await recordAudit(actor, { action: "auth.password_changed", entityType: "users", entityId: user._id, summary: "Password changed; other sessions signed out" });
}

// --- Email verification -------------------------------------------------------------------------

export async function sendVerificationEmail(userId: ObjectId): Promise<string> {
  await connectDb();
  const user = await User.findById(userId).lean();
  if (!user) throw new Error("User not found");
  const now = new Date();
  await EmailVerificationToken.updateMany({ userId, usedAt: null }, { $set: { usedAt: now } });
  const token = generateToken();
  await EmailVerificationToken.create({ tokenHash: hashToken(token), userId, expiresAt: new Date(now.getTime() + VERIFY_MINUTES * 60_000), usedAt: null });
  const url = link("/super-admin/verify-email", token);
  await sendEmail("verify_email", { email: user.email, name: user.fullName }, url);
  return url;
}

export async function resendVerification(emailAddress: string, meta: RequestMeta): Promise<void> {
  await connectDb();
  await enforceRateLimit("resend-verification", [`ip:${meta.ip ?? "unknown"}`, `email:${emailAddress}`], 5, 15 * 60);
  const user = await User.findOne({ email: emailAddress, platformRole: "super_admin", emailVerifiedAt: null }).lean();
  if (user) await sendVerificationEmail(user._id);
}

export async function verifyEmail(token: string, meta: RequestMeta): Promise<void> {
  await connectDb();
  await enforceRateLimit("verify", [`ip:${meta.ip ?? "unknown"}`], 20, 15 * 60);
  const used = await EmailVerificationToken.findOneAndUpdate({ tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }).lean();
  if (!used) throw new HttpError(410, "link_expired", "This link has expired or was already used. Sign in to request a new one.");
  const now = new Date();
  const user = await User.findOneAndUpdate({ _id: used.userId }, { $max: { emailVerifiedAt: now } }, { returnDocument: "after" }).lean();
  if (user) await recordAudit(actorFromUser(user, meta), { action: "auth.email_verified", entityType: "users", entityId: user._id, summary: "Email address verified" });
}

// --- Super Admin accounts (setup script only) ------------------------------------------------------

/**
 * Creates a Super Admin. Only called by `npm run setup:super-admin` (a
 * server-side process with database access): there is no HTTP endpoint that
 * creates Super Admins or changes platformRole.
 */
export async function createSuperAdmin(input: { email: string; fullName: string; password: string; verified?: boolean }): Promise<{ userId: ObjectId; verificationLink: string | null }> {
  await connectDb();
  const existing = await User.findOne({ email: input.email }).lean();
  if (existing) {
    if (existing.platformRole === "super_admin") throw conflict("A Super Admin with that email already exists.");
    throw conflict("That email belongs to an existing RingFlow user. Use a dedicated address for the Super Admin.");
  }
  await checkPasswordPolicy(input.password, input.email).catch((error: unknown) => {
    const fe = (error as HttpError).details?.fieldErrors as Record<string, string> | undefined;
    throw unprocessable(fe?.password ?? "The password doesn't meet the policy.");
  });
  const now = new Date();
  const user = await User.create({
    email: input.email,
    passwordHash: await hashPassword(input.password),
    fullName: input.fullName,
    businessName: "RingFlow Platform",
    platformRole: "super_admin",
    platformStatus: "active",
    emailVerifiedAt: input.verified ? now : null,
    passwordChangedAt: now,
  });
  await recordAudit(null, { action: "super_admin.created", entityType: "users", entityId: user._id, summary: `Super Admin account created for ${input.email} by the setup script` });
  const verificationLink = input.verified ? null : await sendVerificationEmail(user._id);
  return { userId: user._id, verificationLink };
}
