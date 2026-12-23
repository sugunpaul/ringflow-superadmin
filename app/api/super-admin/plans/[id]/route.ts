import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { getPlan, updatePlan } from "@/lib/services/plans";
import { updatePlanSchema } from "@/lib/validation/billing";

export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getPlan(requireId(params.id, "plan")));

/** PATCH: prices, limits and features. The plan code can't change; existing subscriptions keep their terms until reassigned. */
export const PATCH = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "plan");
  return updatePlan(ctx.actor, id, await readJson(req, updatePlanSchema));
});
