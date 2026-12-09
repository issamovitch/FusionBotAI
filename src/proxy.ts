import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/session-token";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  const isDashboard =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");

  if (isDashboard) {
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }

    if (pathname === "/dashboard/admin" || pathname.startsWith("/dashboard/admin/")) {
      return NextResponse.redirect(new URL("/dashboard/users", request.url));
    }

    if (pathname.startsWith("/dashboard/users") && session.role !== "admin") {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  // Deliberately no redirect from /login or /forgot-password here: the proxy
  // only sees the JWT, so a revoked/expired DB session would bounce between
  // /login and /dashboard forever. Those pages check the session themselves
  // (DB-verified) and redirect only when it is genuinely valid.
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
