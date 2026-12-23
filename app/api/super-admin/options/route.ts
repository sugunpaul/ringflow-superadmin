import { superAdminRoute } from "@/lib/api/middleware";
import { listSuperAdmins, organizationOptions } from "@/lib/services/common";
import { listPlans } from "@/lib/services/plans";

/** GET: choices for forms (active plans, Super Admins to assign, organizations). */
export const GET = superAdminRoute(async () => {
  const [plans, superAdmins, organizations] = await Promise.all([listPlans({ activeOnly: true }), listSuperAdmins(), organizationOptions()]);
  return { plans, superAdmins, organizations };
});
