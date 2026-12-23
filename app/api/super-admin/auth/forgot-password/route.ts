import { publicRoute } from "@/lib/api/middleware";
import { readJson, requestMeta } from "@/lib/api/request";
import { requestPasswordReset } from "@/lib/services/auth";
import { emailOnlySchema } from "@/lib/validation/auth";

/** POST: always answers the same way, whether or not the email belongs to a Super Admin. */
export const POST = publicRoute(async ({ req }) => {
  const { email } = await readJson(req, emailOnlySchema);
  await requestPasswordReset(email, requestMeta(req));
  return { message: "If that email belongs to a Super Admin, a reset link is on its way." };
});
