import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { createPlan, listPlans } from "@/lib/services/plans";
import { createPlanSchema } from "@/lib/validation/billing";

export const GET = superAdminRoute(async ({ req }) => listPlans({ activeOnly: req.nextUrl.searchParams.get("active") === "1" }));

export const POST = superAdminRoute(async ({ req, ctx }) => jsonOk(await createPlan(ctx.actor, await readJson(req, createPlanSchema)), { status: 201 }));
