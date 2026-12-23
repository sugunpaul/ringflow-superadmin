import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { getTicket, updateTicket } from "@/lib/services/support";
import { ticketUpdateSchema } from "@/lib/validation/misc";

/** GET: ticket, replies, internal notes and history. */
export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getTicket(requireId(params.id, "ticket")));

/** PATCH: status, priority, assignee (must be a Super Admin). */
export const PATCH = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "ticket");
  return updateTicket(ctx.actor, id, await readJson(req, ticketUpdateSchema));
});
