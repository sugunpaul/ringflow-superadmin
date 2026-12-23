import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listAuditLogs } from "@/lib/services/audit-log";
import { findOrganization, requireId } from "@/lib/services/common";
import { listAuditQuery } from "@/lib/validation/misc";

/** GET: audit trail for one client (their own activity and Super Admin actions on them). */
export const GET = superAdminRoute<{ id: string }>(async ({ req, params }) => {
  const org = await findOrganization(requireId(params.id, "client"));
  return listAuditLogs({ ...readQuery(req, listAuditQuery), org: org._id.toHexString() });
});
