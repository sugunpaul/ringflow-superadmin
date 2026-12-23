import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { requireId } from "@/lib/services/common";
import { changeClientSubscription } from "@/lib/services/subscriptions";
import { changeSubscriptionSchema } from "@/lib/validation/clients";

/** PUT: assign a plan (upgrade, downgrade, interval change or trial). Recorded in subscription_history. */
export const PUT = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "client");
  return changeClientSubscription(ctx.actor, id, await readJson(req, changeSubscriptionSchema));
});
