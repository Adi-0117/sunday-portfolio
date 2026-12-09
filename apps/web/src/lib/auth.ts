import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { authConfig, isAllowed, SESSION_COOKIE } from "./session";

/**
 * Which portfolio this request may read. Every page and Server Function that touches
 * portfolio data gets its slug here, so the login is checked next to the data, not only
 * in the proxy. Locally with no login configured the app stays open, as before.
 */
export async function currentSlug(): Promise<string> {
  const auth = authConfig();
  // With a login (or a broken one) nothing may be prerendered at build time: decide per
  // request. The session check also reads the clock.
  if (auth.mode !== "off") await connection();
  if (auth.mode === "misconfigured") throw new Error("Login is not configured; refusing to serve portfolio data.");
  if (auth.mode === "on") {
    const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!isAllowed(cookie, auth.config)) redirect("/login");
  }
  return process.env.PORTFOLIO_SLUG ?? "demo";
}

export async function signedIn(): Promise<boolean> {
  const auth = authConfig();
  if (auth.mode !== "on") return false;
  await connection();
  return isAllowed((await cookies()).get(SESSION_COOKIE)?.value, auth.config);
}
