import { OID, model, Schema, opts, timestamps, createdOnly, trimmed } from "@/lib/db/models/_define";
import { PLATFORM_ROLES } from "@/lib/constants";

/**
 * `users` is shared with Phase 1 (ringflow-main owns its validator: email,
 * passwordHash, fullName and businessName are required). Super Admins are
 * ordinary user documents with the server-controlled `platformRole` field,
 * which no API accepts from a request. Their passwordHash is bcrypt, so they
 * cannot sign in to the Phase 1 apps (which verify scrypt hashes) with it.
 */
const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, match: /^[^@\sA-Z]+@[^@\sA-Z]+\.[^@\sA-Z]+$/ },
    passwordHash: { type: String, required: true, maxlength: 512, select: false },
    fullName: trimmed(120, true),
    businessName: trimmed(200, true),
    emailVerifiedAt: { type: Date, default: null },
    platformRole: { type: String, enum: [...PLATFORM_ROLES, null], default: undefined },
    platformStatus: { type: String, enum: ["active", "disabled"], default: undefined },
    lastLoginAt: { type: Date, default: undefined },
    passwordChangedAt: { type: Date, default: undefined },
  },
  opts("users", timestamps),
);
userSchema.index({ email: 1 }, { name: "email_unique", unique: true });
userSchema.index({ platformRole: 1 }, { name: "platformRole", sparse: true });
export const User = model("User", userSchema);

/** Super Admin sessions (cookie rf_sa_session). Separate from Phase 1's site and workspace sessions. */
const adminSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, minlength: 64, maxlength: 128 },
    userId: { type: OID, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    ip: { type: String, maxlength: 64, default: null },
    userAgent: { type: String, maxlength: 300, default: null },
  },
  opts("super_admin_sessions", createdOnly),
);
adminSessionSchema.index({ tokenHash: 1 }, { name: "tokenHash_unique", unique: true });
adminSessionSchema.index({ userId: 1 }, { name: "userId" });
adminSessionSchema.index({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: 0 });
export const AdminSession = model("AdminSession", adminSessionSchema);

function tokenSchema(collection: string) {
  const s = new Schema(
    {
      tokenHash: { type: String, required: true, minlength: 64, maxlength: 128 },
      userId: { type: OID, ref: "User", required: true },
      expiresAt: { type: Date, required: true },
      usedAt: { type: Date, default: null },
      requestedIp: { type: String, maxlength: 64, default: null },
    },
    opts(collection, createdOnly),
  );
  s.index({ tokenHash: 1 }, { name: "tokenHash_unique", unique: true });
  s.index({ userId: 1, usedAt: 1 }, { name: "userId_usedAt" });
  s.index({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: 0 });
  return s;
}

/** Super Admin password reset links (single use, hashed, 1 hour). */
export const PasswordResetToken = model("PasswordResetToken", tokenSchema("password_reset_tokens"));
/** Super Admin email verification links (single use, hashed, 24 hours). */
export const EmailVerificationToken = model("EmailVerificationToken", tokenSchema("email_verification_tokens"));

/**
 * Phase 1's workspace tokens (ringflow-admin). Used only to issue the Client
 * Admin invitation, so the invited person chooses their own password in the
 * client workspace: the Super Admin never sees or sets it.
 */
const workspaceAuthTokenSchema = new Schema(
  {
    tokenHash: { type: String, required: true, minlength: 64, maxlength: 128 },
    userId: { type: OID, ref: "User", required: true },
    purpose: { type: String, enum: ["verify_email", "reset_password", "invite"], required: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  opts("workspace_auth_tokens"),
);
workspaceAuthTokenSchema.index({ tokenHash: 1 }, { name: "tokenHash_unique", unique: true });
workspaceAuthTokenSchema.index({ userId: 1, purpose: 1 }, { name: "userId_purpose" });
workspaceAuthTokenSchema.index({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: 0 });
export const WorkspaceAuthToken = model("WorkspaceAuthToken", workspaceAuthTokenSchema);

/** Fixed-window counters for rate limiting, shared by every app instance. */
const rateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
  },
  opts("rate_limits"),
);
rateLimitSchema.index({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: 0 });
export const RateLimit = model("RateLimit", rateLimitSchema);
