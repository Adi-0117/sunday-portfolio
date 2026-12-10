// What the worker's answer engine returns, and the shape the pages show. Shared by the Ask
// action (server) and the ask-about-a-story box (browser, from the streamed steps).

export type AskSentence = {
  text: string;
  citations: { doc: number; cited_text: string }[];
};
export type AskSource = {
  title: string;
  kind: string;
  url: string | null;
  excerpt: string;
};
export type AskResult =
  | {
      ok: true;
      sentences: AskSentence[];
      sources: AskSource[];
      personal: boolean;
      dropped: number;
      latencyMs: number;
      costUsd: number;
      /** Ask about a story only: Sunday's own reasoning, reviewed, shown apart from the facts. */
      thinking?: string[];
    }
  | { ok: false; error: string };

export type WorkerAnswer = {
  error?: string;
  blocks: AskSentence[];
  sources: AskSource[];
  personal: boolean;
  dropped: number;
  thinking?: string[];
  latency_ms?: number;
  cost_usd?: number;
};

export const MAX_QUESTION = 500;

export function toResult(out: WorkerAnswer): AskResult {
  if (out.error) return { ok: false, error: out.error };
  return {
    ok: true,
    sentences: out.blocks,
    sources: out.sources,
    personal: out.personal,
    dropped: out.dropped,
    latencyMs: out.latency_ms ?? 0,
    costUsd: out.cost_usd ?? 0,
    thinking: out.thinking,
  };
}

/** One line of the ask-about-a-story stream: a step as it happens, then the answer. */
export type StoryStep =
  | { step: "reading" }
  | { step: "writing" }
  | { step: "thinking" }
  | { step: "sources"; titles: string[] }
  | { step: "checking"; count: number }
  | { step: "reviewing"; count: number }
  | { step: "checked"; kept: number; dropped: number; blocks: AskSentence[]; sources: AskSource[] }
  | { step: "reviewed"; kept: number; dropped: number }
  | { step: "done"; result: WorkerAnswer }
  | { step: "error"; error: string };
