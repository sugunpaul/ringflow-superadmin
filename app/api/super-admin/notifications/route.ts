import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { broadcast, getAlerts, listBroadcasts } from "@/lib/services/notifications";
import { broadcastSchema } from "@/lib/validation/misc";

/** GET: live alerts for the console plus notifications already sent to clients. */
export const GET = superAdminRoute(async () => {
  const [alerts, sent] = await Promise.all([getAlerts(), listBroadcasts()]);
  return { alerts, sent };
});

/** POST: send an in-app notification to Client Admins (all, or one organization's users). */
export const POST = superAdminRoute(
  async ({ req, ctx }) => jsonOk(await broadcast(ctx.actor, await readJson(req, broadcastSchema)), { status: 201 }),
  { rateLimit: { limit: 10, windowSeconds: 600 } },
);
