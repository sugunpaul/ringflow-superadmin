import "server-only";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

/** bcrypt cost. 12 ≈ 250 ms per hash: slow for attackers, fine for an admin login. */
const BCRYPT_ROUNDS = 12;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** Only bcrypt hashes are accepted: a Phase 1 scrypt hash or an unset password ("!unset$...") never matches. */
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored || !/^\$2[aby]\$\d{2}\$/.test(stored)) {
    await bcrypt.compare(password, await getDummyHash()); // same timing either way
    return false;
  }
  return bcrypt.compare(password, stored);
}

let dummyHash: Promise<string> | null = null;
/** Spends the same time on unknown emails as on real ones, so timing doesn't reveal accounts. */
export function getDummyHash(): Promise<string> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString("hex"), BCRYPT_ROUNDS);
  return dummyHash;
}

/** 256-bit random token for cookies and email links. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Tokens are stored as SHA-256 hashes, so a database leak doesn't expose usable sessions or links. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Matches the Phase 1 "invited, no password yet" marker (ringflow-admin/lib/auth/crypto.ts). */
export function unusablePasswordHash(): string {
  return `!unset$${randomBytes(16).toString("base64url")}`;
}
