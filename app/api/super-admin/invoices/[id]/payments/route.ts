import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { recordPayment } from "@/lib/services/billing";
import { requireId } from "@/lib/services/common";
import { recordPaymentSchema } from "@/lib/validation/billing";

/** POST: record a manual payment against the invoice (can't exceed the balance). */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "invoice");
  return jsonOk(await recordPayment(ctx.actor, id, await readJson(req, recordPaymentSchema)), { status: 201 });
});
