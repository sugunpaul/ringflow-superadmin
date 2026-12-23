import { publicRoute } from "@/lib/api/middleware";
import { readJson, requestMeta } from "@/lib/api/request";
import { resetPassword } from "@/lib/services/auth";
import { resetPasswordSchema } from "@/lib/validation/auth";

/** POST: single-use token + new password. Signs out every existing session. */
export const POST = publicRoute(async ({ req }) => {
  const input = await readJson(req, resetPasswordSchema);
  await resetPassword(input, requestMeta(req));
  return { message: "Your password was reset. Sign in with the new password." };
});
