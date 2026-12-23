import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { updateOnboardingStep } from "@/lib/services/clients";
import { requireId } from "@/lib/services/common";
import { onboardingUpdateSchema } from "@/lib/validation/clients";

/** PATCH { step, completed }: tick an onboarding step on or off. */
export const PATCH = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "client");
  const { step, completed } = await readJson(req, onboardingUpdateSchema);
  return updateOnboardingStep(ctx.actor, id, step, completed);
});
