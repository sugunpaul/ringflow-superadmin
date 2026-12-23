import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson, readQuery } from "@/lib/api/request";
import { createClient, listClients } from "@/lib/services/clients";
import { createClientSchema, listClientsQuery } from "@/lib/validation/clients";

/** GET: search, filter (plan, status, registration date, sample), sort and paginate clients. */
export const GET = superAdminRoute(async ({ req }) => listClients(readQuery(req, listClientsQuery)));

/**
 * POST: creates the organization, its Client Admin (invited: they set their
 * own password), membership, settings, subscription and onboarding in one
 * transaction. The response never contains a password or token.
 */
export const POST = superAdminRoute(
  async ({ req, ctx }) => jsonOk(await createClient(ctx.actor, await readJson(req, createClientSchema)), { status: 201 }),
  { rateLimit: { limit: 30, windowSeconds: 60 } },
);
