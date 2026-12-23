import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listPayments } from "@/lib/services/billing";
import { listPaymentsQuery } from "@/lib/validation/billing";

export const GET = superAdminRoute(async ({ req }) => listPayments(readQuery(req, listPaymentsQuery)));
