import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { applyInvoiceAction, getInvoice } from "@/lib/services/billing";
import { requireId } from "@/lib/services/common";
import { invoiceActionSchema } from "@/lib/validation/billing";

export const GET = superAdminRoute<{ id: string }>(async ({ params }) => getInvoice(requireId(params.id, "invoice")));

/** POST { action }: finalize, void, mark_uncollectible. */
export const POST = superAdminRoute<{ id: string }>(async ({ req, params, ctx }) => {
  const id = requireId(params.id, "invoice");
  const input = await readJson(req, invoiceActionSchema);
  return applyInvoiceAction(ctx.actor, id, { action: input.action, reason: "reason" in input ? input.reason : null });
});
