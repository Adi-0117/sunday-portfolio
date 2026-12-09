// "Refresh from Zerodha", step 1: send Adi to Zerodha's own login page. A random state
// value rides along (cookie here, redirect_params there) so the callback only accepts a
// login that started from this button. Needs our own login first (currentSlug).

import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { currentSlug } from "@/lib/auth";
import { callbackUrl, kiteApiKey } from "@/lib/kite";

export async function GET(request: NextRequest) {
  const cb = callbackUrl();
  if (request.headers.get("host") !== cb.host) {
    return NextResponse.redirect(new URL("/api/kite/login", cb.origin));
  }
  const back = new URL("/portfolio", cb.origin);
  const slug = await currentSlug();
  const apiKey = kiteApiKey();
  if (slug !== "me") {
    back.searchParams.set("kite", "demo");
    return NextResponse.redirect(back);
  }
  if (!apiKey) {
    back.searchParams.set("kite", "not-configured");
    return NextResponse.redirect(back);
  }
  const state = randomBytes(16).toString("hex");
  const login = new URL("https://kite.zerodha.com/connect/login");
  login.searchParams.set("v", "3");
  login.searchParams.set("api_key", apiKey);
  login.searchParams.set("redirect_params", `state=${state}`);
  const res = NextResponse.redirect(login);
  res.cookies.set("kite_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/kite",
    maxAge: 600,
  });
  return res;
}
