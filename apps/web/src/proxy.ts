// First gate for the invite-only login: every page and API route needs a validly signed,
// unexpired session, except the login page and the Google sign-in routes (and, with guest
// view on, the pages: lib/auth.ts viewerSlug shows guests the demo portfolio only). Whether that
// person is still invited, and whose portfolio they see, is checked next to the data
// (lib/auth.ts reads the database; the proxy doesn't).

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, guestView, openToGuests, sessionEmail, SESSION_COOKIE } from "@/lib/session";

export function proxy(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode === "off") return NextResponse.next();
  if (auth.mode === "misconfigured") {
    return new NextResponse("Login is not configured for this deployment.", { status: 503 });
  }
  const path = req.nextUrl.pathname;
  if (openToGuests(path, guestView()) || sessionEmail(req.cookies.get(SESSION_COOKIE)?.value, auth.config)) {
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
