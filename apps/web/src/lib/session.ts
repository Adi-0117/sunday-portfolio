// Signed session cookie for the invite-only login (Sign in with Google). The cookie holds
// the account's email and an expiry, signed with AUTH_SECRET (HMAC-SHA256). Who is invited
// lives in the database (lib/users.ts); this file stays pure, so it's unit-tested. The
// proxy checks only the signature; lib/auth.ts checks the invite next to the data.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "sunday_session";
export const STATE_COOKIE = "sunday_oauth_state";
export const SESSION_DAYS = 30;

export type AuthConfig = {
  clientId: string;
  clientSecret: string;
  secret: string;
  adminEmail: string; // AUTH_ALLOWED_EMAIL: the first admin (Adi), lowercased
};

/**
 * Login is on when all four settings are present. On Vercel it must be on: a deployed copy
 * without it is refused outright, never served open.
 */
export function authConfig(env: Record<string, string | undefined> = process.env):
  | { mode: "on"; config: AuthConfig }
  | { mode: "off" }
  | { mode: "misconfigured" } {
  const c = {
    clientId: env.AUTH_GOOGLE_ID ?? "",
    clientSecret: env.AUTH_GOOGLE_SECRET ?? "",
    secret: env.AUTH_SECRET ?? "",
    adminEmail: (env.AUTH_ALLOWED_EMAIL ?? "").trim().toLowerCase(),
  };
  const set = Object.values(c).filter(Boolean).length;
  if (set === 4 && c.secret.length >= 32 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.adminEmail)) {
    return { mode: "on", config: c };
  }
  if (set === 0 && !env.VERCEL) return { mode: "off" };
  return { mode: "misconfigured" };
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

export function makeSession(uid: string, secret: string, now = Date.now()): string {
  const payload = b64(JSON.stringify({ uid, exp: now + SESSION_DAYS * 86_400_000 }));
  return `${payload}.${sign(payload, secret)}`;
}

/** The user id in a valid, unexpired cookie signed with `secret`; otherwise null. */
export function readSession(cookie: string | undefined, secret: string, now = Date.now()): string | null {
  if (!cookie) return null;
  const [payload, mac] = cookie.split(".");
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof uid === "string" && typeof exp === "number" && exp > now ? uid : null;
  } catch {
    return null;
  }
}

/** The signed-in email, if the cookie is a valid session. Whether that email is still invited is lib/users.ts's call. */
export function sessionEmail(cookie: string | undefined, config: AuthConfig, now = Date.now()): string | null {
  return readSession(cookie, config.secret, now);
}

/**
 * At sign-in: an invited, unrevoked email gets in; the admin email gets in the first time
 * even with no row (that makes the first admin); everyone else is refused.
 */
export function mayEnter(
  email: string,
  invite: { revokedAt: Date | null } | undefined,
  adminEmail: string,
): "yes" | "first-admin" | "no" {
  if (invite) return invite.revokedAt ? "no" : "yes";
  return email === adminEmail ? "first-admin" : "no";
}

const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/**
 * The email in a Google ID token, if it is for this app, unexpired, carries our nonce and a
 * verified email; otherwise null. The token comes straight from Google's token endpoint
 * over TLS (never from the browser), so per OpenID Connect the signature check can rest on
 * TLS; the claims are still checked here.
 */
export function emailFromIdToken(
  idToken: string | undefined,
  want: { clientId: string; nonce: string },
  now = Date.now(),
): string | null {
  const parts = (idToken ?? "").split(".");
  if (parts.length !== 3) return null;
  try {
    const c = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const audOk = c.aud === want.clientId || (Array.isArray(c.aud) && c.aud.includes(want.clientId));
    if (!GOOGLE_ISSUERS.has(c.iss) || !audOk) return null;
    if (typeof c.exp !== "number" || c.exp * 1000 <= now) return null;
    if (!want.nonce || c.nonce !== want.nonce) return null;
    if (c.email_verified !== true || typeof c.email !== "string") return null;
    return c.email.toLowerCase();
  } catch {
    return null;
  }
}

/** Where to go after login: only a path on this site, never another site. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/api/auth")) {
    return process.env.NEXT_PUBLIC_SUNDAY_SHELL === "hotel" ? "/home" : "/today";
  }
  return next;
}

/**
 * Guest view: with SUNDAY_GUEST_VIEW=demo, signed-out visitors may look at the pages, always on
 * the synthetic demo portfolio. Any other value (or none) keeps everything behind the login.
 */
export function guestView(env: Record<string, string | undefined> = process.env): boolean {
  return env.SUNDAY_GUEST_VIEW === "demo";
}

/** What a signed-out visitor may open: with guest view on, every page, but never the API. */
export function openToGuests(path: string, guests: boolean): boolean {
  return isPublicPath(path) || (guests && path !== "/api" && !path.startsWith("/api/"));
}

/** Paths that must work while signed out, the hotel pictures included. Everything else needs the session. */
export function isPublicPath(path: string): boolean {
  return path === "/login" || path === "/privacy" || path.startsWith("/api/auth/") || /^\/hotel\/[\w-]+\.webp$/.test(path);
}
