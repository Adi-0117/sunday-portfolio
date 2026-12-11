// Google sends the user back here. Check the state, swap the code for an ID token, check
// the token (our app, unexpired, our nonce, verified email), and sign in only if the email
// is invited (lib/users.ts). Only the email is kept; nothing else from Google is stored.

import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, emailFromIdToken, makeSession, safeNext, SESSION_COOKIE, SESSION_DAYS, STATE_COOKIE } from "@/lib/session";
import { enter } from "@/lib/users";

const UA = "sunday-portfolio/0.1";

function refuse(req: NextRequest, why: string) {
  const url = new URL("/login", req.url);
  url.searchParams.set("error", why);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth" });
  return res;
}

export async function GET(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode !== "on") return new NextResponse("Login is not configured.", { status: 503 });
  const q = req.nextUrl.searchParams;
  const [state, next] = (req.cookies.get(STATE_COOKIE)?.value ?? "").split("|");
  const got = q.get("state") ?? "";
  if (!state || state.length !== got.length || !timingSafeEqual(Buffer.from(state), Buffer.from(got))) {
    return refuse(req, "expired");
  }
  const code = q.get("code");
  if (!code) return refuse(req, "cancelled");

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { Accept: "application/json", "User-Agent": UA },
      body: new URLSearchParams({
        client_id: auth.config.clientId,
        client_secret: auth.config.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: new URL("/api/auth/callback", req.url).toString(),
      }),
      cache: "no-store",
    });
    const { id_token } = (await tokenRes.json()) as { id_token?: string };
    const email = emailFromIdToken(id_token, { clientId: auth.config.clientId, nonce: state });
    if (!email) return refuse(req, "google");
    const user = await enter(email, auth.config.adminEmail);
    if (!user) return refuse(req, "not-allowed");

    const res = NextResponse.redirect(new URL(safeNext(next), req.url));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth" });
    res.cookies.set(SESSION_COOKIE, makeSession(user.email, auth.config.secret), {
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
    });
    return res;
  } catch {
    return refuse(req, "google");
  }
}
