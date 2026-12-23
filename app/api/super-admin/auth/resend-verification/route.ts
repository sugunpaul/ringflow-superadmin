import { publicRoute } from "@/lib/api/middleware";
import { readJson, requestMeta } from "@/lib/api/request";
import { resendVerification } from "@/lib/services/auth";
import { emailOnlySchema } from "@/lib/validation/auth";

/** POST: same answer whether or not the address is an unverified Super Admin. */
export const POST = publicRoute(async ({ req }) => {
  const { email } = await readJson(req, emailOnlySchema);
  await resendVerification(email, requestMeta(req));
  return { message: "If that address needs verifying, a new link is on its way." };
});
