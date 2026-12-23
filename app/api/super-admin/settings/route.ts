import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { getPlatformSettings, updatePlatformSettings } from "@/lib/services/settings";
import { platformSettingsSchema } from "@/lib/validation/settings";

export const GET = superAdminRoute(async () => getPlatformSettings());

/** PUT: all sections at once (validated strictly); changed keys are audited. */
export const PUT = superAdminRoute(async ({ req, ctx }) => updatePlatformSettings(ctx.actor, await readJson(req, platformSettingsSchema)), {
  rateLimit: { limit: 20, windowSeconds: 60 },
});
