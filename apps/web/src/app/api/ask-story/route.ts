// Ask about a story, streamed: one JSON line per step (sources found, writing, checking,
// thinking it through, reviewing), then the answer, so the page shows what is happening
// instead of a still screen. Locally the worker runs as a program (`ask-story --stream`;
// the question is an argument, no shell); in the cloud the worker service streams the same
// lines and this route passes them through. The proxy refuses signed-out /api calls, and
// currentSlug() checks the login again here.

import { spawn } from "node:child_process";

import { MAX_QUESTION } from "@/lib/ask-result";
import { currentSlug } from "@/lib/auth";
import { remoteWorker, workerBin } from "@/lib/worker";

export const maxDuration = 120;

const TIMEOUT_MS = 115_000;
const encoder = new TextEncoder();
const line = (o: object) => encoder.encode(JSON.stringify(o) + "\n");

function ndjson(body: ReadableStream<Uint8Array>) {
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store, no-transform",
    },
  });
}

function fail(error: string) {
  return ndjson(
    new ReadableStream({
      start(c) {
        c.enqueue(line({ step: "error", error }));
        c.close();
      },
    }),
  );
}

export async function POST(request: Request) {
  const slug = await currentSlug();
  let body: { kind?: unknown; ref?: unknown; question?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("That request didn't make sense.");
  }
  const kind = body.kind === "world" || body.kind === "company" ? body.kind : null;
  const ref = typeof body.ref === "string" ? body.ref : "";
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const validRef = kind === "world" ? /^\d{1,9}$/.test(ref) : kind === "company" && /^[A-Z0-9]{12}$/.test(ref);
  if (!kind || !validRef) return fail("That story isn't available.");
  if (question.length < 3) return fail("Ask a question first.");
  if (question.length > MAX_QUESTION) return fail(`Please keep it under ${MAX_QUESTION} characters.`);

  if (remoteWorker()) {
    try {
      const res = await fetch(new URL("/ask-story/stream", process.env.WORKER_URL), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Worker-Token": process.env.WORKER_TOKEN ?? "",
        },
        body: JSON.stringify({ kind, ref, question, slug }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok || !res.body) return fail(`The answer engine answered ${res.status}.`);
      return ndjson(res.body);
    } catch (e) {
      return fail(`The answer engine failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    }
  }

  // Local: run the worker and pass its lines through as they come.
  const child = spawn(workerBin(), ["ask-story", "--stream", "--kind", kind, "--ref", ref, "--slug", slug, "--", question], {
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    windowsHide: true,
  });
  let closed = false; // also set when the reader goes away (page left mid-answer)
  return ndjson(
    new ReadableStream({
      start(c) {
        let answered = false; // the worker sent its last line (done or error)
        let err = "";
        const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
        const finish = (error?: string) => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          if (!answered)
            c.enqueue(
              line({
                step: "error",
                error: error || "The answer engine stopped.",
              }),
            );
          c.close();
        };
        child.stdout.on("data", (d: Buffer) => {
          if (closed) return;
          const text = d.toString("utf-8");
          if (/"step": ?"(done|error)"/.test(text)) answered = true;
          c.enqueue(encoder.encode(text));
        });
        child.stderr.on("data", (d: Buffer) => (err = (err + d.toString("utf-8")).slice(-2000)));
        child.on("close", () => finish(err.trim().split("\n").pop()));
        child.on("error", (e) => finish(e.message));
      },
      cancel() {
        closed = true;
        child.kill();
      },
    }),
  );
}
