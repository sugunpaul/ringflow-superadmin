import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { SESSION_COOKIE, resolveSession, type ResolvedSession } from "@/lib/auth/session";
import type { Actor } from "@/lib/services/audit";

/**
 * Session checks for Server Components. Route Handlers use lib/api/middleware.ts;
 * both resolve the session from the database and read the role from the user
 * document, never from the client. The proxy (proxy.ts) only redirects
 * visitors without a cookie: it is not the security boundary, this is.
 */

/** The current session, or null. Deduplicated per request. */
export const getPageSession = cache(async (): Promise<ResolvedSession | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  // With partial prefetching, cookies() can resolve during a prefetch render;
  // the session check compares against the current time, so it must run at request time.
  await io();
  return resolveSession(token);
});

/** Redirects to the login page unless the visitor is a signed-in Super Admin. */
export async function requireSuperAdminPage(): Promise<ResolvedSession> {
  const session = await getPageSession();
  if (!session) redirect("/super-admin/login");
  if (session.user.platformRole !== "super_admin") redirect("/super-admin/login?error=forbidden");
  return session;
}

/** The audit actor for a page-initiated read (not used for mutations, which go through the API). */
export async function pageActor(session: ResolvedSession): Promise<Actor> {
  const h = await headers();
  return {
    userId: session.userId,
    email: session.user.email,
    fullName: session.user.fullName,
    ip: (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
  };
}
