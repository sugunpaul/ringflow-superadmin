import "server-only";

import type { PipelineStage } from "mongoose";
import { connectDb } from "@/lib/db/connection";
import { toObjectId } from "@/lib/db/ids";
import { AuditLog, PlatformAuditLog } from "@/lib/db/models";
import { addDays, zonedDayStart } from "@/lib/dates";
import { calendar, skipFor, userDirectory, type Page } from "@/lib/services/common";
import { escapeRegex } from "@/lib/validation/common";
import type { ListAuditQuery } from "@/lib/validation/misc";
import { PAGE_SIZE } from "@/lib/constants";

export interface AuditRow {
  id: string;
  scope: "organization" | "platform";
  action: string;
  entityType: string;
  summary: string;
  actorType: string;
  actorName: string;
  actorEmail: string | null;
  organizationId: string | null;
  organizationName: string | null;
  ip: string | null;
  createdAt: string;
}

/** Both audit trails in one timeline: client-scoped audit_logs and platform_audit_logs. Read-only. */
export async function listAuditLogs(q: ListAuditQuery): Promise<Page<AuditRow>> {
  await connectDb();
  const cal = await calendar();
  const common: Record<string, unknown> = {};
  if (q.q) common.$or = [{ summary: { $regex: escapeRegex(q.q), $options: "i" } }, { action: { $regex: escapeRegex(q.q), $options: "i" } }];
  if (q.from || q.to) common.createdAt = { ...(q.from ? { $gte: zonedDayStart(q.from, cal.tz) } : {}), ...(q.to ? { $lt: zonedDayStart(addDays(q.to, 1), cal.tz) } : {}) };

  const orgMatch: Record<string, unknown> = { ...common };
  if (q.org) orgMatch.organizationId = toObjectId(q.org);
  if (q.actor === "super_admin") orgMatch.actorType = "super_admin";
  if (q.actor === "client") orgMatch.actorType = { $ne: "super_admin" };

  const includeOrg = q.scope !== "platform";
  const includePlatform = q.scope !== "organization" && q.actor !== "client";
  const platformMatch: Record<string, unknown> = { ...common, ...(q.org ? { organizationId: toObjectId(q.org) } : {}) };
  const project = (scope: string) => ({ $project: { action: 1, entityType: 1, summary: 1, actorId: 1, actorType: 1, actorEmail: 1, organizationId: 1, ip: 1, details: 1, createdAt: 1, scope: { $literal: scope } } });

  const pipeline: PipelineStage[] = [
    { $match: includeOrg ? orgMatch : { _id: null } },
    project("organization"),
    ...(includePlatform ? [{ $unionWith: { coll: PlatformAuditLog.collection.collectionName, pipeline: [{ $match: platformMatch }, project("platform")] } } as PipelineStage] : []),
    {
      $facet: {
        rows: [
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: skipFor(q.page) },
          { $limit: PAGE_SIZE },
          { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1 } }] } },
        ] as PipelineStage.FacetPipelineStage[],
        total: [{ $count: "n" }],
      },
    },
  ];
  const [result] = await AuditLog.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[] }>(pipeline);
  const rows = result?.rows ?? [];
  const users = await userDirectory(rows.map((r) => (r.actorId as import("@/lib/db/ids").ObjectId | null) ?? null));
  return {
    rows: rows.map((r) => {
      const details = (r.details ?? {}) as Record<string, unknown>;
      const actorId = r.actorId ? String(r.actorId) : null;
      const scope = r.scope as "organization" | "platform";
      return {
        id: String(r._id),
        scope,
        action: r.action as string,
        entityType: r.entityType as string,
        summary: r.summary as string,
        actorType: scope === "platform" ? (actorId ? "super_admin" : "system") : ((r.actorType as string | undefined) ?? (actorId ? "client_user" : "system")),
        actorName: actorId ? (users.get(actorId)?.fullName ?? "Unknown user") : "System",
        actorEmail: actorId ? (users.get(actorId)?.email ?? (r.actorEmail as string | null) ?? null) : null,
        organizationId: r.organizationId ? String(r.organizationId) : null,
        organizationName: (r.org as { name: string }[])[0]?.name ?? null,
        ip: ((r.ip ?? details.ip) as string | null) ?? null,
        createdAt: (r.createdAt as Date).toISOString(),
      };
    }),
    total: result?.total[0]?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
  };
}
