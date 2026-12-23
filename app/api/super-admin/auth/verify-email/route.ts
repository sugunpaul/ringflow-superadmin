import { publicRoute } from "@/lib/api/middleware";
import { readJson, requestMeta } from "@/lib/api/request";
import { verifyEmail } from "@/lib/services/auth";
import { verifyEmailSchema } from "@/lib/validation/auth";

/** POST: consumes an email verification token (POST, so link scanners that GET the page can't use it up). */
export const POST = publicRoute(async ({ req }) => {
  const { token } = await readJson(req, verifyEmailSchema);
  await verifyEmail(token, requestMeta(req));
  return { message: "Your email address is verified. You can sign in now." };
});
