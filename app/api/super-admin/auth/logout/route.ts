import { NextResponse } from "next/server";
import { publicRoute } from "@/lib/api/middleware";
import { requestMeta } from "@/lib/api/request";
import { SESSION_COOKIE, destroySession, resolveSession } from "@/lib/auth/session";
import { recordLogout } from "@/lib/services/auth";

/** POST: ends the session in the database and clears the cookie (works even if the session already expired). */
export const POST = publicRoute(async ({ req }) => {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await resolveSession(token);
  await destroySession(token);
  if (session) {
    const meta = requestMeta(req);
    await recordLogout({ userId: session.userId, email: session.user.email, fullName: session.user.fullName, ...meta });
  }
  const res = NextResponse.json({ success: true, data: { signedOut: true } }, { headers: { "Cache-Control": "private, no-store" } });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "strict", path: "/", expires: new Date(0) });
  return res;
});
