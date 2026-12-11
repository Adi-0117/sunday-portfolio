// Upload a CAS statement PDF from the app (Adi's decision, 2026-12-11): the PDF and its
// password go to the worker in memory only (stdin locally, the request body to the private
// worker service in the cloud). Nothing here writes, logs or returns them. The worker's
// importer strips PAN, folio, name and contact details; only that summary is saved, then
// the portfolio is rebuilt. The proxy refuses signed-out /api calls; currentSlug() checks
// the login again.

import { currentSlug } from "@/lib/auth";
import { callWorker, remoteWorker, runWorker } from "@/lib/worker";

export const maxDuration = 180;

const MAX_BYTES = 4 * 1024 * 1024;

export type StatementResult =
  | {
      ok: true;
      source: string; // "contract note" for a broker's contract note
      as_of: string;
      funds: number;
      stocks: number;
      trades?: number; // contract notes: new trades saved
      waiting?: boolean; // contract notes: no statement yet to roll them forward from
      notes: string[];
    }
  | { ok: false; error: string };

const fail = (error: string) => Response.json({ ok: false, error } satisfies StatementResult);

export async function POST(request: Request) {
  const slug = await currentSlug();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("That upload didn't make sense.");
  }
  const file = form.get("file");
  const password = form.get("password");
  if (!(file instanceof File) || file.size === 0) return fail("Choose the statement PDF first.");
  if (file.size > MAX_BYTES) return fail("That file is over 4 MB. Statements are usually much smaller.");
  if (typeof password !== "string" || !password || password.length > 64) return fail("Enter the statement's password.");
  const pdf = Buffer.from(await file.arrayBuffer());
  if (pdf.subarray(0, 4).toString("latin1") !== "%PDF") return fail("That isn't a PDF.");

  const body = { password, pdf_b64: pdf.toString("base64"), slug };
  try {
    const out = remoteWorker()
      ? await callWorker<StatementResult>("/import-statement", body, 170_000)
      : await runWorker(["import-statement"], JSON.stringify(body), 170_000).then(
          (text) => JSON.parse(text.slice(text.indexOf("{\"ok\""))) as StatementResult,
        );
    return Response.json(out);
  } catch {
    return fail("The statement reader didn't answer. Try again in a minute.");
  }
}
