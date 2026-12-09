// GitHub sends the user back here. Check the state, swap the code for a token, read the
// account's numeric id, and sign in only if it is the one allowed account. The GitHub
// token is used once and never stored.

import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { authConfig, makeSession, safeNext, SESSION_COOKIE, SESSION_DAYS, STATE_COOKIE } from "@/lib/session";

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
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({
        client_id: auth.config.clientId,
        client_secret: auth.config.clientSecret,
        code,
        redirect_uri: new URL("/api/auth/callback", req.url).toString(),
      }),
      cache: "no-store",
    });
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    if (!access_token) return refuse(req, "github");
    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${access_token}`, Accept: "application/vnd.github+json", "User-Agent": UA },
      cache: "no-store",
    });
    const user = (await userRes.json()) as { id?: number };
    if (String(user.id ?? "") !== auth.config.allowedId) return refuse(req, "not-allowed");

    const res = NextResponse.redirect(new URL(safeNext(next), req.url));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth" });
    res.cookies.set(SESSION_COOKIE, makeSession(auth.config.allowedId, auth.config.secret), {
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
    });
    return res;
  } catch {
    return refuse(req, "github");
  }
}
