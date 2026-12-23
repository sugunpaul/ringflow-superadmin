import "server-only";

import type { ClientSession } from "mongoose";
import { AuditLog, PlatformAuditLog } from "@/lib/db/models";
import type { ObjectId } from "@/lib/db/ids";

/** Who performed an action. Always built from a verified session, never from a request body. */
export interface Actor {
  userId: ObjectId;
  email: string;
  fullName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: ObjectId | null;
  /** Set for actions on a client: the entry also appears in that client's activity log. */
  organizationId?: ObjectId | null;
  summary: string;
  details?: Record<string, unknown>;
}

/** Keys that must never be written to an audit log, at any depth. */
const SECRET_KEYS = /pass(word)?|secret|token|hash|credential|api[-_]?key|authorization|cookie/i;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  if (value instanceof Date || (value as { _bsontype?: string })._bsontype) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[redacted]" : scrub(v, depth + 1)]));
}

/**
 * Append-only audit trail for administrative actions. There is no update or
 * delete path for audit entries anywhere in this app.
 */
export async function recordAudit(actor: Actor | null, entry: AuditEntry, session: ClientSession | null = null): Promise<void> {
  const details = scrub({ ...(entry.details ?? {}) }) as Record<string, unknown>;
  const base = {
    action: entry.action.slice(0, 80),
    entityType: entry.entityType.slice(0, 60),
    entityId: entry.entityId ?? null,
    summary: entry.summary.slice(0, 300),
  };
  if (entry.organizationId) {
    await AuditLog.create(
      [
        {
          ...base,
          organizationId: entry.organizationId,
          actorId: actor?.userId ?? null,
          actorType: actor ? "super_admin" : "system",
          details: { ...details, actorEmail: actor?.email ?? null, ip: actor?.ip ?? null },
        },
      ],
      { session },
    );
    return;
  }
  await PlatformAuditLog.create(
    [
      {
        ...base,
        organizationId: null,
        actorId: actor?.userId ?? null,
        actorEmail: actor?.email ?? null,
        details,
        ip: actor?.ip ?? null,
        userAgent: actor?.userAgent?.slice(0, 300) ?? null,
      },
    ],
    { session },
  );
}
