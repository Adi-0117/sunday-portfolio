// "Check now" (and the first check right after connecting): ask the worker to read this
// person's new statement emails. Returns its PII-free summary.

import { currentSlug } from "@/lib/auth";
import { callWorker, remoteWorker, runWorker } from "@/lib/worker";

export const maxDuration = 180;

export type GmailSyncResult =
  | { ok: true; note: string; imported?: { source: string; as_of: string; funds: number; stocks: number }[] }
  | { ok: false; error: string };

export async function POST() {
  const slug = await currentSlug();
  try {
    const out = remoteWorker()
      ? await callWorker<GmailSyncResult>("/gmail-sync", { slug }, 170_000)
      : await runWorker(["gmail-sync", "--slug", slug, "--json"], "", 170_000).then(
          (text) => JSON.parse(text.slice(text.indexOf("{\"ok\""))) as GmailSyncResult,
        );
    return Response.json(out);
  } catch {
    return Response.json({ ok: false, error: "Couldn't check your email just now. Try again in a minute." });
  }
}
