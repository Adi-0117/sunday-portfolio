// Start GitHub sign-in: a random state in a short-lived cookie, then GitHub's own page.

import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, safeNext, STATE_COOKIE } from "@/lib/session";

export function GET(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode !== "on") return new NextResponse("Login is not configured.", { status: 503 });
  const state = randomBytes(24).toString("base64url");
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", auth.config.clientId);
  url.searchParams.set("redirect_uri", new URL("/api/auth/callback", req.url).toString());
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");
  // No scope: the public profile (numeric id) is all we read.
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
