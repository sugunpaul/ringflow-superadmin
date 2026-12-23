import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { setClientStatus } from "@/lib/services/clients";
import { requireId } from "@/lib/services/common";
import { clientStatusSchema } from "@/lib/validation/clients";

/** POST { action: "activate" | "suspend", reason }: suspending blocks the client's workspace access. */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "client");
  const { action, reason } = await readJson(req, clientStatusSchema);
  return setClientStatus(ctx.actor, id, action, reason);
});
