import { z } from "zod";
import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { INTEGRATION_STATUSES } from "@/lib/constants";
import { listIntegrations } from "@/lib/services/integrations";
import { optionalEnum } from "@/lib/validation/common";

const query = z.object({ kind: optionalEnum(["call", "whatsapp"] as const), status: optionalEnum(INTEGRATION_STATUSES) });

/** GET: provider connection status per client. Credentials are never read or returned. */
export const GET = superAdminRoute(async ({ req }) => listIntegrations(readQuery(req, query)));
