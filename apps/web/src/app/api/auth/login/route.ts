// Start Google sign-in: a random state (also used as the nonce) in a short-lived cookie,
// then Google's own page.

import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, safeNext, STATE_COOKIE } from "@/lib/session";

export function GET(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode !== "on") return new NextResponse("Login is not configured.", { status: 503 });
  const state = randomBytes(24).toString("base64url");
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", auth.config.clientId);
  url.searchParams.set("redirect_uri", new URL("/api/auth/callback", req.url).toString());
  url.searchParams.set("response_type", "code");
  // Only who you are: no Google data beyond the email address is asked for.
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", state);
  url.searchParams.set("prompt", "select_account");
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, `${state}|${next}`, {
    httpOnly: true,
    secure: req.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 600,
  });
  return res;
}
