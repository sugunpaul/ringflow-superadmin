import { superAdminRoute } from "@/lib/api/middleware";
import { readJson } from "@/lib/api/request";
import { changePassword } from "@/lib/services/auth";
import { changePasswordSchema } from "@/lib/validation/auth";

/** POST: current + new password. Other sessions are signed out; this one stays. */
export const POST = superAdminRoute(async ({ req, ctx }) => {
  const input = await readJson(req, changePasswordSchema);
  await changePassword(ctx.actor, ctx.session.sessionId, input);
  return { message: "Password changed. Your other sessions were signed out." };
});
