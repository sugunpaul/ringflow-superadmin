import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { addInternalNote } from "@/lib/services/support";
import { internalNoteSchema } from "@/lib/validation/misc";

/** POST: an internal note. Stored apart from support_replies, so the client never receives it. */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "ticket");
  const { body } = await readJson(req, internalNoteSchema);
  return jsonOk(await addInternalNote(ctx.actor, id, body), { status: 201 });
});
