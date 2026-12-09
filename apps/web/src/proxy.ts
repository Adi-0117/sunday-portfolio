// First gate for the one-person login: every page and API route needs a valid session,
// except the login page and the Google sign-in routes. Pages and Server Functions check
// again next to the data (lib/auth.ts), so this is not the only line of defence.

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, isAllowed, isPublicPath, SESSION_COOKIE } from "@/lib/session";

export function proxy(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode === "off") return NextResponse.next();
  if (auth.mode === "misconfigured") {
    return new NextResponse("Login is not configured for this deployment.", { status: 503 });
  }
  const path = req.nextUrl.pathname;
  if (isPublicPath(path) || isAllowed(req.cookies.get(SESSION_COOKIE)?.value, auth.config)) {
    return NextResponse.next();
  }
  if (path.startsWith("/api/")) return new NextResponse("Sign in first.", { status: 401 });
  const login = new URL("/login", req.url);
  login.searchParams.set("next", path + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next's own static files and the favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
