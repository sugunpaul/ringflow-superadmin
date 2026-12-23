import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listSubscriptions } from "@/lib/services/subscriptions";
import { listSubscriptionsQuery } from "@/lib/validation/billing";

export const GET = superAdminRoute(async ({ req }) => listSubscriptions(readQuery(req, listSubscriptionsQuery)));
