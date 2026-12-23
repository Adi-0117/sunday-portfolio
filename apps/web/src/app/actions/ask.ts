"use server";

// Ask anything: runs the Python worker's `sunday ask --json` (retrieval, Claude answer with
// citations, claim check) and returns its JSON: locally as a program (the question is an
// execFile argument, no shell), in the cloud over HTTP to the worker service. Reachable by
// any POST, so it checks the login first (currentSlug).
// Ask about a story streams its steps instead: see app/api/ask-story/route.ts.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { MAX_QUESTION, toResult, type AskResult, type WorkerAnswer } from "@/lib/ask-result";
import { currentSlug, isGuest } from "@/lib/auth";
import { callWorker, remoteWorker, workerBin } from "@/lib/worker";

const run = promisify(execFile);

export async function ask(question: string): Promise<AskResult> {
  const q = question.trim();
  if (q.length < 3) return { ok: false, error: "Ask a question first." };
  if (q.length > MAX_QUESTION) return { ok: false, error: `Please keep it under ${MAX_QUESTION} characters.` };
  if (await isGuest()) return { ok: false, error: "Asking questions needs an invite: sign in first." };
  const slug = await currentSlug();
  try {
    let out: WorkerAnswer;
    if (remoteWorker()) {
      out = await callWorker<WorkerAnswer>("/ask", { question: q, slug });
    } else {
      const { stdout } = await run(workerBin(), ["ask", "--json", "--slug", slug, "--", q], {
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      });
      out = JSON.parse(stdout.slice(stdout.indexOf("{")));
    }
    return toResult(out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `The answer engine failed: ${msg.split("\n").slice(-3).join(" ").slice(0, 300)}` };
  }
}
