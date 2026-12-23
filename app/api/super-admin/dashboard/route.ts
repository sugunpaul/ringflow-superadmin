import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { getDashboard } from "@/lib/services/analytics";
import { rangeQuery } from "@/lib/validation/misc";

/** GET ?range=&from=&to=&org=&sample=exclude: every metric is aggregated from the database. */
export const GET = superAdminRoute(async ({ req }) => getDashboard(readQuery(req, rangeQuery)));
