import "server-only";

import path from "node:path";

import { config } from "dotenv";

// The Zerodha routes don't touch the database module, which is where the repo-root .env is
// otherwise loaded, so load it here too (a no-op where the platform sets the variables).
config({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });

export function kiteEnv() {
  return {
    apiKey: process.env.KITE_API_KEY ?? "",
    slug: process.env.PORTFOLIO_SLUG ?? "demo",
  };
}

/** The redirect URL registered with Zerodha. The login state cookie must live on that same
 * host, or the browser won't send it back to the callback (localhost and 127.0.0.1 are
 * different hosts). Override with KITE_REDIRECT_URL. */
export function callbackUrl(): URL {
  return new URL(process.env.KITE_REDIRECT_URL ?? "http://127.0.0.1:3000/api/kite/callback");
}
