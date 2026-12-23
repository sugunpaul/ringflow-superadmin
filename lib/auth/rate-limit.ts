import "server-only";

import { RateLimit } from "@/lib/db/models";
import { tooManyRequests } from "@/lib/api/errors";

/**
 * Fixed-window rate limiting stored in MongoDB, so every app instance shares
 * the same counters (an in-memory limiter resets per instance and per deploy).
 * Each window is one document `{ _id: "<bucket>:<key>:<window>", count }`,
 * removed by a TTL index when it expires.
 */
export async function consumeRateLimit(bucket: string, key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const id = `${bucket}:${key.slice(0, 200)}:${windowStart}`;
  const doc = await RateLimit.findOneAndUpdate(
    { _id: id },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowStart + windowMs) } },
    { upsert: true, returnDocument: "after", lean: true },
  );
  const count = doc?.count ?? 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfterSeconds };
}

/** Throws 429 when any of the keys is over its limit. */
export async function enforceRateLimit(bucket: string, keys: string[], limit: number, windowSeconds: number): Promise<void> {
  for (const key of keys) {
    const r = await consumeRateLimit(bucket, key, limit, windowSeconds);
    if (!r.allowed) throw tooManyRequests(r.retryAfterSeconds);
  }
}
