import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { listInvoices } from "@/lib/services/billing";
import { findOrganization, requireId } from "@/lib/services/common";
import { listInvoicesQuery } from "@/lib/validation/billing";

/** GET: this client's invoices. The organization comes from the validated path, not the query. */
export const GET = superAdminRoute<{ id: string }>(async ({ req, params }) => {
  const org = await findOrganization(requireId(params.id, "client"));
  return listInvoices({ ...readQuery(req, listInvoicesQuery), org: org._id.toHexString() });
});
