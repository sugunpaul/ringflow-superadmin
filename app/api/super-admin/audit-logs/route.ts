import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listAuditLogs } from "@/lib/services/audit-log";
import { listAuditQuery } from "@/lib/validation/misc";

/** GET: read-only. There is no endpoint that edits or deletes audit entries. */
export const GET = superAdminRoute(async ({ req }) => listAuditLogs(readQuery(req, listAuditQuery)));
