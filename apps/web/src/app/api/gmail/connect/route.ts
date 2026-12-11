// Connect Gmail, step 1: the person submits their PAN (the statements' password), and we
// send them to Google to allow read access. The PAN and a random state ride along in a
// short-lived, sealed, http-only cookie, so nothing is stored until Google says yes.

import { randomBytes } from "node:crypto";

import { NextResponse } from "next/server";

import { currentSlug } from "@/lib/auth";
import { GMAIL_COOKIE, GMAIL_SCOPE, gmailAvailable } from "@/lib/gmail";
import { cleanPan, dataKey, seal } from "@/lib/sealed";
import { authConfig } from "@/lib/session";

const back = (req: Request, outcome: string) =>
  NextResponse.redirect(new URL(`/portfolio?gmail=${outcome}`, req.url), 303);

export async function POST(req: Request) {
  const slug = await currentSlug();
  const auth = authConfig();
  const key = dataKey();
  if (!gmailAvailable() || auth.mode !== "on" || !key) return back(req, "unavailable");
  const form = await req.formData().catch(() => null);
  const pan = cleanPan(String(form?.get("pan") ?? ""));
  if (!pan) return back(req, "bad-pan");

  const state = randomBytes(16).toString("hex");
  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.search = new URLSearchParams({
    client_id: auth.config.clientId,
    redirect_uri: new URL("/api/gmail/callback", req.url).toString(),
    response_type: "code",
    scope: `openid email ${GMAIL_SCOPE}`,
    access_type: "offline", // a refresh token, so the daily check works without them
    prompt: "consent select_account", // always a refresh token; let them pick the mailbox statements go to
    state,
    nonce: state,
  }).toString();

  const res = NextResponse.redirect(google, 303);
  res.cookies.set(GMAIL_COOKIE, seal(JSON.stringify({ state, pan, slug }), "gmail-oauth", key), {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/gmail",
    maxAge: 600,
  });
  return res;
}
