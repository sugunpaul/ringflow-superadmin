import { superAdminRoute } from "@/lib/api/middleware";
import { readQuery } from "@/lib/api/request";
import { globalSearch } from "@/lib/services/search";
import { searchQuery } from "@/lib/validation/misc";

/** GET ?q=: clients, client users, leads, invoices and tickets (top bar search). */
export const GET = superAdminRoute(async ({ req }) => ({ results: await globalSearch(readQuery(req, searchQuery).q) }), {
  rateLimit: { limit: 120, windowSeconds: 60 },
});
