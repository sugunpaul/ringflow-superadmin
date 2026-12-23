import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { getLead, updateLead } from "@/lib/services/leads";
import { updateLeadSchema } from "@/lib/validation/leads";

export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getLead(requireId(params.id, "lead")));

/** PATCH: details, status (history kept), assignee, follow-up date and notes. */
export const PATCH = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "lead");
  return updateLead(ctx.actor, id, await readJson(req, updateLeadSchema));
});
