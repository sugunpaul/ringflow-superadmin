import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { getUsageAnalytics } from "@/lib/services/analytics";
import { findOrganization, requireId } from "@/lib/services/common";
import { rangeQuery } from "@/lib/validation/misc";

/** GET: this client's calls, messages and plan consumption for a date range. */
export const GET = superAdminRoute<{ id: string }>(async ({ req, params }) => {
  const org = await findOrganization(requireId(params.id, "client"));
  return getUsageAnalytics({ ...readQuery(req, rangeQuery), org: org._id.toHexString(), sample: undefined });
});
