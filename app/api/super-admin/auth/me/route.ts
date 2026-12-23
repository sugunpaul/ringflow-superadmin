import { superAdminRoute } from "@/lib/api/middleware";

/** GET: the signed-in Super Admin (role re-read from the database on every request). */
export const GET = superAdminRoute(async ({ ctx }) => ({
  user: ctx.session.user,
  sessionExpiresAt: ctx.session.expiresAt.toISOString(),
}));
