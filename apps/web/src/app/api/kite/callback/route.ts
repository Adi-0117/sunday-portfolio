// "Refresh from Zerodha", step 2: Zerodha sends Adi back here with a one-time request
// token. We check the login and the state from step 1, hand the token to the worker (on
// stdin locally, in a POST body to the private worker service in the cloud; it opens
// a session, reads holdings and trades, ends the session, reloads the portfolio), then
// return to /portfolio with the outcome. No Zerodha token is stored anywhere.

import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { currentSlug } from "@/lib/auth";
import { callbackUrl } from "@/lib/kite";
import { callWorker, remoteWorker, runWorker } from "@/lib/worker";

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(request: NextRequest) {
  const slug = await currentSlug();
  const q = request.nextUrl.searchParams;
  const back = new URL("/portfolio", callbackUrl().origin);
  const expected = request.cookies.get("kite_state")?.value ?? "";
  const done = (outcome: string, msg?: string) => {
    back.searchParams.set("kite", outcome);
    if (msg) back.searchParams.set("msg", msg.slice(0, 200));
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: "kite_state", path: "/api/kite" });
    return res;
  };

  if (slug !== "me") return done("demo"); // the Kite app is Adi's personal one (see login/route.ts)
  if (!expected || !same(q.get("state") ?? "", expected)) {
    return done("error", "This login didn't start from the Refresh button here. Try the button again.");
  }
  if (q.get("status") !== "success") return done("cancelled");
  const token = q.get("request_token") ?? "";
  if (!/^[A-Za-z0-9]{8,64}$/.test(token)) return done("error", "Zerodha didn't send a usable login token.");

  try {
    let result: { ok: boolean; error?: string };
    if (remoteWorker()) {
      result = await callWorker("/kite-sync", { request_token: token, slug }, 180_000);
    } else {
      const out = await runWorker(["kite-sync", "--json", "--slug", slug], token + "\n", 180_000);
      result = JSON.parse(out.slice(out.lastIndexOf("{\"ok\"")));
    }
    return result.ok ? done("ok") : done("error", result.error);
  } catch (e) {
    return done("error", e instanceof Error ? e.message : String(e));
  }
}
