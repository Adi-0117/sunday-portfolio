"use client";

import { useState, useTransition } from "react";

import { ask, type AskResult } from "@/app/actions/ask";
import { Glossed } from "@/components/glossary";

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
    <div className="space-y-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(question);
        }}
        className="space-y-3"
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
            className="rounded-md bg-[var(--text-primary)] px-4 py-2 text-sm font-medium text-[var(--surface-1)] disabled:opacity-40"
          >
            {pending ? "Thinking…" : "Ask"}
          </button>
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
      </form>

      {pending && (
        <p className="text-sm text-[var(--text-secondary)]">
          Searching your documents, writing an answer, then checking every sentence against the sources (about
          15 seconds)…
        </p>
      )}

      {result && !result.ok && <p className="text-sm text-[var(--text-secondary)]">{result.error}</p>}

      {result?.ok && asked && <Answer question={asked} r={result} />}
    </div>
  );
}

function Answer({ question, r }: { question: string; r: Extract<AskResult, { ok: true }> }) {
  // Number only the sources the answer actually cites, in order of first use.
  const order: number[] = [];
  for (const s of r.sentences) for (const c of s.citations) if (!order.includes(c.doc)) order.push(c.doc);
  const num = new Map(order.map((d, i) => [d, i + 1]));

  return (
    <article className="space-y-5">
      <h2 className="text-lg font-semibold">{question}</h2>
      <div className="space-y-2 text-[15px] leading-relaxed">
        {r.sentences.map((s, i) => (
          <span key={i}>
            <Glossed text={s.text} />
            {[...new Set(s.citations.map((c) => num.get(c.doc)!))].map((n) => (
              <a key={n} href={`#src-${n}`} className="ml-0.5 align-super text-[11px] text-[var(--series-1)]">
                [{n}]
              </a>
            ))}{" "}
          </span>
        ))}
      </div>

      {order.length > 0 && (
        <ol className="space-y-2 border-t border-[var(--border)] pt-4 text-sm">
          {order.map((d) => {
            const src = r.sources[d];
            const quotes = [
              ...new Set(r.sentences.flatMap((s) => s.citations.filter((c) => c.doc === d).map((c) => c.cited_text))),
            ];
            return (
              <li key={d} id={`src-${num.get(d)}`} className="flex gap-2">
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
                    <span key={k} className="mt-0.5 block border-l-2 border-[var(--border)] pl-2 text-xs italic text-[var(--text-secondary)]">
                      “{qt.trim().slice(0, 240)}”
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <p className="text-xs text-[var(--text-secondary)]">
        {r.personal && "Used your portfolio · "}
        {r.dropped > 0 && `${r.dropped} unsupported sentence${r.dropped === 1 ? "" : "s"} removed · `}
        {(r.latencyMs / 1000).toFixed(1)} s · ${r.costUsd.toFixed(4)} · Answers come only from the sources listed; not
        investment advice.
      </p>
    </article>
  );
}
