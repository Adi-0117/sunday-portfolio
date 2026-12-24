"use client";

import { useState, useTransition } from "react";

import { ask } from "@/app/actions/ask";
import type { AskResult } from "@/lib/ask-result";
import { Glossed } from "@/components/glossary";
import { HOTEL } from "@/hotel/flag";

const EXAMPLES = [
  "How does ITC make its money?",
  "Which of my funds fell the most in the last 30 days?",
  "What's happening with HDFC Bank's management?",
  "How much of my money is in banks?",
];

export function AskBox() {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult | null>(null);
  const [pending, start] = useTransition();

  function submit(q: string) {
    if (!q.trim() || pending) return;
    setQuestion(q);
    setAsked(q);
    setResult(null);
    start(async () => setResult(await ask(q)));
  }

  return (
    <div className="concierge space-y-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(question);
        }}
        className="concierge-question space-y-3"
      >
        <label htmlFor="q" className="sr-only">
          Your question
        </label>
        <textarea
          id="q"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(question);
            }
          }}
          rows={2}
          maxLength={500}
          placeholder="Ask about a company you own, or about your own portfolio…"
          className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3 text-base outline-none focus:border-[var(--series-1)]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={pending || !question.trim()}
            className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-40"
          >
            {pending ? "Thinking…" : "Ask"}
          </button>
          <div role="group" aria-label="Example questions" className="concierge-examples contents">
            {HOTEL && <p>Or ask one of these</p>}
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => submit(ex)}
                disabled={pending}
                className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </form>

      <div aria-live="polite" className="space-y-8">
      {pending && (
        <p className="text-sm text-[var(--text-secondary)]">
          Searching your documents, writing an answer, then checking every sentence against the sources (about 15
          seconds)…
        </p>
      )}

      {result && !result.ok && <p className="text-sm text-[var(--text-secondary)]">{result.error}</p>}

      {result?.ok && asked && <Answer question={asked} r={result} />}
      </div>
    </div>
  );
}

export function Answer({
  question,
  r,
  small = false,
  anchor = "src",
  pending = false,
}: {
  question: string;
  r: Extract<AskResult, { ok: true }>;
  /** Inside a page section (ask about a story): an h3 instead of an h2. */
  small?: boolean;
  /** Prefix for source anchors, unique per answer when several share a page. */
  anchor?: string;
  /** Facts are checked and shown; the reasoning part is still being written. */
  pending?: boolean;
}) {
  const Heading = small ? "h3" : "h2";
  // Number only the sources the answer actually cites, in order of first use.
  const order: number[] = [];
  for (const s of r.sentences) for (const c of s.citations) if (!order.includes(c.doc)) order.push(c.doc);
  const num = new Map(order.map((d, i) => [d, i + 1]));

  return (
    <article className="concierge-answer space-y-5">
      <Heading>{question}</Heading>
      <div className="space-y-2 text-[15px] leading-relaxed">
        {r.sentences.map((s, i) => (
          <span key={i}>
            <Glossed text={s.text} />
            {[...new Set(s.citations.map((c) => num.get(c.doc)!))].map((n) => (
              <a key={n} href={`#${anchor}-${n}`} className="ml-0.5 align-super text-[11px] text-[var(--series-1)]">
                [{n}]
              </a>
            ))}{" "}
          </span>
        ))}
      </div>

      {pending && (
        <aside
          className="rounded-2xl border-l-2 border-[var(--accent)]/50 bg-[var(--wash,rgb(255_255_255/0.02))] px-5 py-4"
          aria-live="polite"
        >
          <p className="eyebrow">Thinking it through</p>
          <div className="mt-3 space-y-2 motion-safe:animate-pulse" aria-hidden>
            <div className="h-3 w-11/12 rounded bg-[var(--edge,rgb(255_255_255/0.07))]" />
            <div className="h-3 w-4/5 rounded bg-[var(--edge,rgb(255_255_255/0.07))]" />
            <div className="h-3 w-2/3 rounded bg-[var(--edge,rgb(255_255_255/0.07))]" />
          </div>
          <p className="sr-only">Sunday is working out how this connects.</p>
        </aside>
      )}

      {r.thinking && r.thinking.length > 0 && (
        <aside className="rounded-2xl border-l-2 border-[var(--accent)] bg-[var(--wash,rgb(255_255_255/0.035))] px-5 py-4">
          <p className="eyebrow">Thinking it through</p>
          <p className="mt-2 text-[15px] leading-relaxed">
            <Glossed text={r.thinking.join(" ")} />
          </p>
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            Sunday&apos;s own reasoning from general knowledge, not from the sources. A way to think about it, not a
            prediction or advice.
          </p>
        </aside>
      )}

      {order.length > 0 && (
        <ol className="concierge-evidence space-y-2 border-t border-[var(--border)] pt-4 text-sm">
          {order.map((d) => {
            const src = r.sources[d];
            const quotes = [
              ...new Set(r.sentences.flatMap((s) => s.citations.filter((c) => c.doc === d).map((c) => c.cited_text))),
            ];
            return (
              <li key={d} id={`${anchor}-${num.get(d)}`} className="flex gap-2">
                <span className="tabular-nums text-[var(--text-secondary)]">[{num.get(d)}]</span>
                <span>
                  {src?.url ? (
                    <a href={src.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                      {src.title}
                    </a>
                  ) : (
                    <span className="font-medium">{src?.title}</span>
                  )}
                  <span className="text-xs text-[var(--text-secondary)]"> · {src?.kind}</span>
                  {quotes.slice(0, 2).map((qt, k) => (
                    <span
                      key={k}
                      className="mt-0.5 block border-l-2 border-[var(--border)] pl-2 text-xs italic text-[var(--text-secondary)]"
                    >
                      “{qt.trim().slice(0, 240)}”
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {!pending && (
        <p className="concierge-limits text-xs text-[var(--text-secondary)]">
          {r.personal && "Used your portfolio · "}
          {r.dropped > 0 && `${r.dropped} unsupported sentence${r.dropped === 1 ? "" : "s"} removed · `}
          {(r.latencyMs / 1000).toFixed(1)} s · ${r.costUsd.toFixed(4)} · Answers come only from the sources listed; not
          investment advice.
        </p>
      )}
    </article>
  );
}
