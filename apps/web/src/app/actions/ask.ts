"use server";

// Ask anything: runs the Python worker's `sunday ask --json` (retrieval, Claude answer with
// citations, claim check) and returns its JSON. The question is passed as an argument to
// execFile (no shell), so its text can't run commands. Reachable by any POST: fine on
// Adi's machine; needs auth and rate limits before this is deployed (roadmap step 2).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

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

function workerBin(): string {
  if (process.env.WORKER_BIN) return process.env.WORKER_BIN;
  const venv = path.resolve(process.cwd(), "../../services/worker/.venv");
  const win = path.join(venv, "Scripts", "sunday.exe");
  return existsSync(win) ? win : path.join(venv, "bin", "sunday");
}

export async function ask(question: string): Promise<AskResult> {
  const q = question.trim();
  if (q.length < 3) return { ok: false, error: "Ask a question first." };
  if (q.length > MAX_QUESTION) return { ok: false, error: `Please keep it under ${MAX_QUESTION} characters.` };
  try {
    const { stdout } = await run(workerBin(), ["ask", "--json", q], {
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    const out = JSON.parse(stdout.slice(stdout.indexOf("{")));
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
