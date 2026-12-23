import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { authConfig, guestView, sessionEmail, SESSION_COOKIE } from "./session";
import { type SignedInUser, userFor } from "./users";

/**
 * The signed-in person, if they're still invited; null when signed out, uninvited, or
 * the login is off (local use).
 */
export async function currentUser(): Promise<SignedInUser | null> {
  const auth = authConfig();
  if (auth.mode === "off") return null;
  // With a login (or a broken one) nothing may be prerendered at build time: decide per
  // request. The session check also reads the clock.
  await connection();
  if (auth.mode === "misconfigured") return null;
  const email = sessionEmail((await cookies()).get(SESSION_COOKIE)?.value, auth.config);
  return email ? userFor(email) : null;
}

/**
 * Which portfolio this request may read. Every page and Server Function that touches
 * portfolio data gets its slug here, so the login and the invite are checked next to the
 * data, not only in the proxy. Locally with no login configured the app stays open on
 * PORTFOLIO_SLUG, as before.
 */
export async function currentSlug(): Promise<string> {
  const mode = authConfig().mode;
  if (mode === "off") return process.env.PORTFOLIO_SLUG ?? "demo";
  if (mode === "misconfigured") {
    await connection();
    throw new Error("Login is not configured; refusing to serve portfolio data.");
  }
  const user = await currentUser();
  if (!user) redirect("/login?error=not-allowed");
  if (!user.consented) redirect("/welcome");
  return user.slug;
}

const GUEST_SLUG = "demo";

/** Signed out (or not invited) while guest view is on. */
export async function isGuest(): Promise<boolean> {
  return authConfig().mode === "on" && guestView() && (await currentUser()) === null;
}

/**
 * Which portfolio this request may *look at*: the person's own, or the synthetic demo for a
 * guest. Only for pages and for actions that write nothing on a demo portfolio. Anything that
 * writes, costs money or calls the worker uses currentSlug(), which always needs a sign-in.
 */
export async function viewerSlug(): Promise<string> {
  return (await isGuest()) ? GUEST_SLUG : currentSlug();
}

/** For pages about the person themselves (consent, their data): the signed-in user, or off to sign in. */
export async function requireUser(): Promise<SignedInUser> {
  const user = await currentUser();
  if (!user) redirect("/login?error=not-allowed");
  return user;
}

/** For admin pages and actions: the admin, or off to the home page. */
export async function requireAdmin(): Promise<SignedInUser> {
  const user = await currentUser();
  if (!user?.isAdmin) redirect("/");
  return user;
}
