import "server-only";

import { connectDb } from "@/lib/db/connection";
import { CallProviderAccount, Organization, PhoneNumber, WhatsappProviderAccount } from "@/lib/db/models";
import type { INTEGRATION_STATUSES } from "@/lib/constants";

export interface IntegrationRow {
  id: string;
  kind: "call" | "whatsapp";
  organizationId: string;
  organizationName: string;
  isSample: boolean;
  provider: string;
  displayName: string;
  status: string;
  configComplete: boolean;
  health: string;
  isDemo: boolean;
  lastCheckedAt: string | null;
  senderNumber: string | null;
}

/**
 * Provider connection status across clients. Only status fields are read:
 * `publicConfig` and the secrets in `integration_credentials` are never
 * queried here, so they can't leak through this page or its API.
 */
export async function listIntegrations(filter: { kind?: "call" | "whatsapp"; status?: (typeof INTEGRATION_STATUSES)[number] } = {}) {
  await connectDb();
  const projection = { organizationId: 1, provider: 1, displayName: 1, status: 1, configComplete: 1, health: 1, isDemo: 1, lastCheckedAt: 1, senderNumber: 1 } as const;
  const match = filter.status ? { status: filter.status } : {};
  const [calls, whatsapp, orgs, numbers] = await Promise.all([
    filter.kind === "whatsapp" ? [] : CallProviderAccount.find(match, projection).lean(),
    filter.kind === "call" ? [] : WhatsappProviderAccount.find(match, projection).lean(),
    Organization.find({}, { name: 1, isSample: 1 }).lean(),
    PhoneNumber.aggregate<{ _id: string; n: number; demo: number }>([{ $group: { _id: "$status", n: { $sum: 1 }, demo: { $sum: { $cond: ["$isSample", 1, 0] } } } }]),
  ]);
  const orgById = new Map(orgs.map((o) => [o._id.toHexString(), o]));
  const toRow = (kind: "call" | "whatsapp") => (p: (typeof calls)[number] & { senderNumber?: string | null }): IntegrationRow => {
    const org = orgById.get(p.organizationId.toHexString());
    return {
      id: p._id.toHexString(),
      kind,
      organizationId: p.organizationId.toHexString(),
      organizationName: org?.name ?? "Deleted organization",
      isSample: Boolean(org?.isSample),
      provider: p.provider,
      displayName: p.displayName,
      status: p.status,
      configComplete: Boolean(p.configComplete),
      health: p.health ?? "unknown",
      isDemo: Boolean(p.isDemo),
      lastCheckedAt: p.lastCheckedAt?.toISOString() ?? null,
      senderNumber: p.senderNumber ?? null,
    };
  };
  const rows = [...calls.map(toRow("call")), ...(whatsapp as (typeof calls)[number][]).map(toRow("whatsapp"))].sort((a, b) => a.organizationName.localeCompare(b.organizationName) || a.kind.localeCompare(b.kind));
  const byStatus = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
  return { rows, byStatus, phoneNumbers: numbers.map((n) => ({ status: n._id, count: n.n, sample: n.demo })) };
}
