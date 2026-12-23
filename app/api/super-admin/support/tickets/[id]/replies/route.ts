import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { replyToTicket } from "@/lib/services/support";
import { ticketReplySchema } from "@/lib/validation/misc";

/** POST: a reply the client sees in their workspace (linked to the ticket and its organization). */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "ticket");
  return jsonOk(await replyToTicket(ctx.actor, id, await readJson(req, ticketReplySchema)), { status: 201 });
});
