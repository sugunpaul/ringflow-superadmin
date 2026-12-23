import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { getUsageAnalytics } from "@/lib/services/analytics";
import { rangeQuery } from "@/lib/validation/misc";

export const GET = superAdminRoute(async ({ req }) => getUsageAnalytics(readQuery(req, rangeQuery)));
