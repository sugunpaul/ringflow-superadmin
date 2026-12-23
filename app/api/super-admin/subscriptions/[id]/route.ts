import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { applySubscriptionAction, getSubscriptionDetail } from "@/lib/services/subscriptions";
import { subscriptionActionSchema } from "@/lib/validation/billing";

/** GET: subscription with its change history. */
export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getSubscriptionDetail(requireId(params.id, "subscription")));

/** POST { action }: extend_trial, end_trial, renew, cancel_at_period_end, set_status. */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "subscription");
  return applySubscriptionAction(ctx.actor, id, await readJson(req, subscriptionActionSchema));
});
