// Signed session cookie for the one-person login. No database: the cookie holds the GitHub
// user id and an expiry, signed with AUTH_SECRET (HMAC-SHA256). Pure, so it's unit-tested;
// the proxy and the server code both use it.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "sunday_session";
export const STATE_COOKIE = "sunday_oauth_state";
export const SESSION_DAYS = 30;

export type AuthConfig = {
  clientId: string;
  clientSecret: string;
  secret: string;
  allowedId: string; // GitHub numeric user id (stable even if the username changes)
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
    clientId: env.AUTH_GITHUB_ID ?? "",
    clientSecret: env.AUTH_GITHUB_SECRET ?? "",
    secret: env.AUTH_SECRET ?? "",
    allowedId: env.AUTH_ALLOWED_GITHUB_ID ?? "",
  };
  const set = Object.values(c).filter(Boolean).length;
  if (set === 4 && c.secret.length >= 32 && /^\d+$/.test(c.allowedId)) return { mode: "on", config: c };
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

/** Is this cookie a session for the one allowed account? */
export function isAllowed(cookie: string | undefined, config: AuthConfig, now = Date.now()): boolean {
  return readSession(cookie, config.secret, now) === config.allowedId;
}

/** Where to go after login: only a path on this site, never another site. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/api/auth")) {
    return "/today";
  }
  return next;
}

/** Paths that must work while signed out. Everything else needs the session. */
export function isPublicPath(path: string): boolean {
  return path === "/login" || path.startsWith("/api/auth/");
}
