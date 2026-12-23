import { NextResponse } from "next/server";
import { publicRoute } from "@/lib/api/middleware";
import { readJson, requestMeta } from "@/lib/api/request";
import { SESSION_COOKIE, cookieOptions } from "@/lib/auth/session";
import { login } from "@/lib/services/auth";
import { loginSchema } from "@/lib/validation/auth";

/** POST: email + password → session cookie (HttpOnly, SameSite=Strict, Secure in production). */
export const POST = publicRoute(async ({ req }) => {
  const input = await readJson(req, loginSchema);
  const { token, expiresAt, user } = await login(input, requestMeta(req));
  const res = NextResponse.json({ success: true, data: { user } }, { headers: { "Cache-Control": "private, no-store" } });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions(expiresAt));
  return res;
});
