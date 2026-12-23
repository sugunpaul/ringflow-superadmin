import "server-only";

import type { mongo } from "mongoose";

type Document = mongo.Document;
import { ALL_MODELS } from "@/lib/db/models";
import { CONTACT_METHODS, LEAD_SOURCES, LEAD_STATUSES } from "@/lib/constants";

/**
 * Creates collections, MongoDB `$jsonSchema` validators and indexes. Runs
 * once per process on first connection (lib/db/connection.ts) and from
 * `npm run db:setup`. Idempotent.
 *
 * Ownership rules, because the `ringflow` database is shared with Phase 1:
 * - Collections the Super Admin introduces get their validator here.
 * - Phase 1 collections keep Phase 1's validator: never replaced here,
 *   except `leads`, which gains the Super Admin's "qualified" status and the
 *   "manual" source. REQUIRED FOLLOW-UP (not yet done): ringflow-main and
 *   ringflow-backEnd re-apply their own `leads` validator with collMod on
 *   every cold start, which reverts this one. Add "qualified" to their
 *   LEAD_STATUSES and "manual" to the `source` enum, or those writes fail.
 * - Indexes come from the Mongoose schemas (lib/db/models). Phase 1 index
 *   names are reused exactly. An index that can't be built (for example a
 *   unique index over existing duplicates) is logged, not fatal, so the
 *   console still starts.
 */

const oid = { bsonType: "objectId" };
const oidOrNull = { bsonType: ["objectId", "null"] };
const date = { bsonType: "date" };
const dateOrNull = { bsonType: ["date", "null"] };
const bool = { bsonType: "bool" };
const num = { bsonType: ["int", "long", "double", "decimal"] };
const str = (max: number, min = 0) => ({ bsonType: "string", minLength: min, maxLength: max });
const strOrNull = (max: number) => ({ bsonType: ["string", "null"], maxLength: max });

const obj = (required: string[], properties: Document): Document => ({ bsonType: "object", required, properties });

/** Validators for collections owned by the Super Admin. */
export const VALIDATORS: Record<string, Document> = {
  subscription_plans: obj(["code", "name", "currency", "monthlyPrice", "yearlyPrice", "includedCallMinutes", "whatsappMessageLimit", "phoneNumberLimit", "teamMemberLimit", "isActive"], {
    code: { bsonType: "string", pattern: "^[a-z0-9][a-z0-9_-]{1,39}$" },
    name: str(80, 1),
    monthlyPrice: { ...num, minimum: 0 },
    yearlyPrice: { ...num, minimum: 0 },
    includedCallMinutes: { ...num, minimum: 0 },
    whatsappMessageLimit: { ...num, minimum: 0 },
    phoneNumberLimit: { ...num, minimum: 1 },
    teamMemberLimit: { ...num, minimum: 1 },
    features: { bsonType: "array", items: { bsonType: "string" } },
    isActive: bool,
  }),
  subscription_history: obj(["organizationId", "subscriptionId", "changeType", "to", "effectiveAt", "createdAt"], {
    organizationId: oid,
    subscriptionId: oid,
    changeType: str(40, 1),
    changedBy: oidOrNull,
    effectiveAt: date,
    createdAt: date,
  }),
  client_onboarding: obj(["organizationId", "steps", "status"], {
    organizationId: oid,
    steps: { bsonType: "array", items: obj(["key", "completed"], { key: str(40, 1), completed: bool, completedAt: dateOrNull }) },
    status: { enum: ["not_started", "in_progress", "completed"] },
  }),
  password_reset_tokens: obj(["tokenHash", "userId", "createdAt", "expiresAt", "usedAt"], { tokenHash: str(128, 64), userId: oid, createdAt: date, expiresAt: date, usedAt: dateOrNull }),
  email_verification_tokens: obj(["tokenHash", "userId", "createdAt", "expiresAt", "usedAt"], { tokenHash: str(128, 64), userId: oid, createdAt: date, expiresAt: date, usedAt: dateOrNull }),
  super_admin_sessions: obj(["tokenHash", "userId", "createdAt", "expiresAt", "lastSeenAt"], { tokenHash: str(128, 64), userId: oid, createdAt: date, expiresAt: date, lastSeenAt: date }),
  support_internal_notes: obj(["organizationId", "ticketId", "authorId", "body", "createdAt"], { organizationId: oid, ticketId: oid, authorId: oid, body: str(5000, 1), createdAt: date }),
  platform_audit_logs: obj(["action", "entityType", "summary", "createdAt"], { action: str(80, 1), entityType: str(60, 1), summary: str(300), actorId: oidOrNull, organizationId: oidOrNull, createdAt: date }),
  platform_settings: obj(["key"], { key: { enum: ["platform"] } }),
  rate_limits: obj(["_id", "count", "expiresAt"], { _id: str(300, 1), count: num, expiresAt: date }),
  // Shared with ringflow-main (keep in sync with ringflow-main/lib/db/schema.ts).
  leads: obj(["source", "status", "contactPerson", "email", "statusHistory", "createdAt", "updatedAt"], {
    source: { enum: [...LEAD_SOURCES] },
    status: { enum: [...LEAD_STATUSES] },
    businessName: strOrNull(200),
    contactPerson: str(120, 1),
    email: { bsonType: "string", maxLength: 254, pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$" },
    phone: strOrNull(40),
    industry: strOrNull(80),
    locations: strOrNull(40),
    dailyCalls: strOrNull(40),
    preferredContactMethod: { enum: [...CONTACT_METHODS, null] },
    requirements: strOrNull(4000),
    notes: strOrNull(10000),
    statusHistory: { bsonType: "array", items: obj(["status", "at"], { status: { enum: [...LEAD_STATUSES] }, at: date }) },
    createdAt: date,
    updatedAt: date,
  }),
};

/** Phase 1 collections whose validators Phase 1 owns: only ensured to exist (Phase 1 applies the validator when it starts). */
const PHASE1_COLLECTIONS = [
  "users",
  "organizations",
  "organization_members",
  "organization_settings",
  "greeting_settings",
  "call_provider_accounts",
  "whatsapp_provider_accounts",
  "phone_numbers",
  "call_workflows",
  "calls",
  "call_events",
  "consent_records",
  "whatsapp_templates",
  "whatsapp_messages",
  "enquiries",
  "subscriptions",
  "usage_records",
  "invoices",
  "payments",
  "support_tickets",
  "support_replies",
  "notifications",
  "audit_logs",
  "workspace_auth_tokens",
  "counters",
];

export interface SchemaReport {
  collections: string[];
  indexes: { collection: string; name: string }[];
  indexErrors: { collection: string; error: string }[];
}

export async function ensureSchema(db: mongo.Db, opts: { log?: boolean } = {}): Promise<SchemaReport> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  const names = new Set<string>([...PHASE1_COLLECTIONS, ...Object.keys(VALIDATORS), ...ALL_MODELS.map((m) => m.collection.collectionName)]);

  for (const name of names) {
    const schema = VALIDATORS[name];
    const options = schema ? { validator: { $jsonSchema: schema }, validationLevel: "strict" as const, validationAction: "error" as const } : {};
    if (!existing.has(name)) {
      try {
        await db.createCollection(name, options);
        continue;
      } catch (error) {
        if ((error as { code?: number }).code !== 48) throw error; // NamespaceExists: created concurrently
      }
    }
    if (schema) await db.command({ collMod: name, ...options });
  }

  const report: SchemaReport = { collections: [...names].sort(), indexes: [], indexErrors: [] };
  for (const model of ALL_MODELS) {
    const collection = model.collection.collectionName;
    for (const [key, options] of model.schema.indexes()) {
      const spec = { key, ...(options as Document) } as mongo.IndexDescription;
      try {
        await db.collection(collection).createIndexes([spec]);
        report.indexes.push({ collection, name: String(spec.name) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report.indexErrors.push({ collection, error: `${String(spec.name)}: ${message}` });
        if (opts.log !== false) console.error(`[db] index ${collection}.${String(spec.name)} not created: ${message}`);
      }
    }
  }
  return report;
}
