import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listTickets } from "@/lib/services/support";
import { listTicketsQuery } from "@/lib/validation/misc";

export const GET = superAdminRoute(async ({ req, ctx }) => listTickets(readQuery(req, listTicketsQuery), ctx.session.userId));
