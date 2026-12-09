"use server";

// Ask anything: runs the Python worker's `sunday ask --json` (retrieval, Claude answer with
// citations, claim check) and returns its JSON: locally as a program (the question is an
// execFile argument, no shell), in the cloud over HTTP to the worker service. Reachable by
// any POST, so it checks the login first (currentSlug).

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { currentSlug } from "@/lib/auth";
import { callWorker, remoteWorker, workerBin } from "@/lib/worker";

const run = promisify(execFile);

export type AskSentence = { text: string; citations: { doc: number; cited_text: string }[] };
export type AskSource = { title: string; kind: string; url: string | null; excerpt: string };
export type AskResult =
  | {
      ok: true;
      sentences: AskSentence[];
      sources: AskSource[];
      personal: boolean;
      dropped: number;
      latencyMs: number;
      costUsd: number;
    }
  | { ok: false; error: string };

const MAX_QUESTION = 500;

export async function ask(question: string): Promise<AskResult> {
  const q = question.trim();
  if (q.length < 3) return { ok: false, error: "Ask a question first." };
  if (q.length > MAX_QUESTION) return { ok: false, error: `Please keep it under ${MAX_QUESTION} characters.` };
  await currentSlug();
  try {
    let out;
    if (remoteWorker()) {
      out = await callWorker<Record<string, never>>("/ask", { question: q });
    } else {
      const { stdout } = await run(workerBin(), ["ask", "--json", q], {
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      });
      out = JSON.parse(stdout.slice(stdout.indexOf("{")));
    }
    return {
      ok: true,
      sentences: out.blocks,
      sources: out.sources,
      personal: out.personal,
      dropped: out.dropped,
      latencyMs: out.latency_ms ?? 0,
      costUsd: out.cost_usd ?? 0,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `The answer engine failed: ${msg.split("\n").slice(-3).join(" ").slice(0, 300)}` };
  }
}
