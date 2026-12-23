import { superAdminRoute } from "@/lib/api/middleware";
import { resendClientInvite } from "@/lib/services/clients";
import { requireId } from "@/lib/services/common";

/** POST: re-sends the Client Admin's invitation (earlier links stop working). */
export const POST = superAdminRoute<{ id: string }>(
  async ({ params, ctx }) => resendClientInvite(ctx.actor, requireId(params.id, "client")),
  { rateLimit: { limit: 10, windowSeconds: 600 } },
);
