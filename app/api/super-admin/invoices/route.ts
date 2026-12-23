import { jsonOk, superAdminRoute } from "@/lib/api/middleware";
import { readJson, readQuery } from "@/lib/api/request";
import { createInvoice, listInvoices } from "@/lib/services/billing";
import { createInvoiceSchema, listInvoicesQuery } from "@/lib/validation/billing";

export const GET = superAdminRoute(async ({ req }) => listInvoices(readQuery(req, listInvoicesQuery)));

/** POST: a manual invoice (no payment gateway is connected yet). */
export const POST = superAdminRoute(async ({ req, ctx }) => jsonOk(await createInvoice(ctx.actor, await readJson(req, createInvoiceSchema)), { status: 201 }));
