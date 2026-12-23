import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { getClientDetail, updateClient } from "@/lib/services/clients";
import { requireId } from "@/lib/services/common";
import { updateClientSchema } from "@/lib/validation/clients";

/** GET: the client's full profile (provider secrets are never read). 400 bad id, 404 unknown. */
export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getClientDetail(requireId(params.id, "client")));

/** PATCH: organization details and primary contact. */
export const PATCH = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "client");
  return updateClient(ctx.actor, id, await readJson(req, updateClientSchema));
});
