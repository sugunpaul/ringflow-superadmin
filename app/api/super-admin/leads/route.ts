import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson, readQuery } from "@/lib/api/request";
import { createLead, listLeads } from "@/lib/services/leads";
import { createLeadSchema, listLeadsQuery } from "@/lib/validation/leads";

export const GET = superAdminRoute(async ({ req, ctx }) => listLeads(readQuery(req, listLeadsQuery), ctx.session.userId));

export const POST = superAdminRoute(async ({ req, ctx }) => jsonOk(await createLead(ctx.actor, await readJson(req, createLeadSchema)), { status: 201 }));
