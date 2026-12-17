import { NextResponse, type NextRequest } from "next/server";

import { demoBaseUrl } from "@/lib/app-url";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session-token";

function requestHost(request: NextRequest): string {
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  return host.split(",")[0]?.trim().toLowerCase() ?? "";
}

function demoHost(): string {
  try {
    return new URL(demoBaseUrl()).host.toLowerCase();
  } catch {
    return "";
  }
}

/** Paths served on the separate DEMO_URL origin (no dashboard/auth/private APIs). */
function isDemoAllowedPath(pathname: string): boolean {
  if (pathname === "/demo" || pathname.startsWith("/demo/")) return true;
  if (
    pathname === "/widget.js" ||
    pathname === "/fusionbot-logo.svg" ||
    pathname === "/favicon.ico"
  ) {
    return true;
  }
  if (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/_next/image") ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/uploads/")
  ) {
    return true;
  }
  if (pathname === "/chatbot" || pathname.startsWith("/chatbot/")) return true;
  if (pathname === "/widget" || pathname.startsWith("/widget/")) return true;
  if (pathname.startsWith("/api/widget/")) return true;
  if (pathname === "/api/chat" || pathname.startsWith("/api/chat/")) return true;
  if (pathname === "/api/realtime/visitor") return true;
  return false;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = requestHost(request);
  const configuredDemoHost = demoHost();
  const isDemoOrigin = Boolean(configuredDemoHost && host === configuredDemoHost);

  if (isDemoOrigin) {
    if (!isDemoAllowedPath(pathname)) {
      return new NextResponse("Not found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
    return NextResponse.next();
  }

  // Never serve magic link demo pages on the main app origin when a separate
  // demo origin is configured. Send old/direct links to DEMO_URL instead.
  if (
    configuredDemoHost &&
    host !== configuredDemoHost &&
    (pathname === "/demo" || pathname.startsWith("/demo/"))
  ) {
    const target = new URL(demoBaseUrl());
    target.pathname = pathname;
    target.search = search;
    return NextResponse.redirect(target);
  }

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
  matcher: ["/((?!_next/static|_next/image).*)"],
};
