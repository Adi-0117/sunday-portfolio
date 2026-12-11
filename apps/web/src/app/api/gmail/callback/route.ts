// Connect Gmail, step 2: Google sends the person back. Check the state from step 1 and that
// they're still the same signed-in person, swap the code for tokens, and store the refresh
// token and PAN sealed. Then back to Portfolio, which runs the first check.

import { timingSafeEqual } from "node:crypto";

import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";

import { db, schema } from "@/db";
import { currentSlug } from "@/lib/auth";
import { GMAIL_COOKIE, GMAIL_SCOPE } from "@/lib/gmail";
import { dataKey, seal, unseal } from "@/lib/sealed";
import { authConfig, emailFromIdToken } from "@/lib/session";

const UA = "sunday-portfolio/0.1";

function done(req: NextRequest, outcome: string) {
  const res = NextResponse.redirect(new URL(`/portfolio?gmail=${outcome}`, req.url));
  res.cookies.delete({ name: GMAIL_COOKIE, path: "/api/gmail" });
  return res;
}

function same(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export async function GET(req: NextRequest) {
  const slug = await currentSlug();
  const auth = authConfig();
  const key = dataKey();
  if (auth.mode !== "on" || !key) return done(req, "unavailable");

  const opened = unseal(req.cookies.get(GMAIL_COOKIE)?.value ?? "", "gmail-oauth", key);
  const pending = opened ? (JSON.parse(opened) as { state: string; pan: string; slug: string }) : null;
  const q = req.nextUrl.searchParams;
  if (!pending || pending.slug !== slug || !same(pending.state, q.get("state") ?? "")) return done(req, "expired");
  const code = q.get("code");
  if (!code) return done(req, "cancelled");

  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { Accept: "application/json", "User-Agent": UA },
      body: new URLSearchParams({
        client_id: auth.config.clientId,
        client_secret: auth.config.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: new URL("/api/gmail/callback", req.url).toString(),
      }),
      cache: "no-store",
    });
    const t = (await r.json()) as { id_token?: string; refresh_token?: string; scope?: string };
    const email = emailFromIdToken(t.id_token, { clientId: auth.config.clientId, nonce: pending.state });
    // They can untick the Gmail box on Google's screen; then there's nothing to connect.
    if (!email || !t.refresh_token || !(t.scope ?? "").split(" ").includes(GMAIL_SCOPE)) return done(req, "not-allowed");

    const [port] = await db.select({ id: schema.portfolios.id }).from(schema.portfolios).where(eq(schema.portfolios.slug, slug));
    if (!port) return done(req, "expired");
    const values = {
      email,
      refreshTokenSealed: seal(t.refresh_token, "gmail-token", key),
      panSealed: seal(pending.pan, "pan", key),
      status: "ok",
      note: null,
      connectedAt: new Date(),
      checkedAt: null,
    };
    await db
      .insert(schema.gmailConnections)
      .values({ portfolioId: port.id, ...values })
      .onConflictDoUpdate({ target: schema.gmailConnections.portfolioId, set: values });
    return done(req, "connected");
  } catch {
    return done(req, "google");
  }
}
