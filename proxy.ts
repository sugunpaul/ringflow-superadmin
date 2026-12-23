import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirects only. Without a session cookie there's no point
 * rendering a console page, so send the visitor to the login page. A cookie
 * being present proves nothing: every page and API route verifies the session
 * and the Super Admin role against the database (lib/auth/page.ts,
 * lib/api/middleware.ts).
 */
const COOKIE = "rf_sa_session";
const PUBLIC = ["/super-admin/login", "/super-admin/forgot-password", "/super-admin/reset-password", "/super-admin/verify-email"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === "/" || pathname === "/super-admin") {
    return NextResponse.redirect(new URL("/super-admin/dashboard", req.url));
  }
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!isPublic && !req.cookies.has(COOKIE)) {
    const login = new URL("/super-admin/login", req.url);
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/super-admin", "/super-admin/:path*"],
};
