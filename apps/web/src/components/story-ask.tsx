"use client";

// Ask about the story on this page: how it happened, what it could lead to, or anything
// else. The answer streams in as steps (sources found, writing, checking, thinking it
// through, reviewing), so there is always something to see. Facts appear as soon as they
// pass the check; the marked "Thinking it through" part follows. Each question is answered
// on its own (no memory between them).

import { useEffect, useRef, useState } from "react";

import { Answer } from "@/app/ask/ask-box";
import { HOTEL } from "@/hotel/flag";
import { toResult, type AskResult, type AskSentence, type AskSource, type StoryStep } from "@/lib/ask-result";
import { SectionHeader } from "@/components/ui";

type Entry = {
  id: number;
  question: string;
  startedAt: number;
  endedAt?: number;
  steps: StoryStep[];
  facts?: { blocks: AskSentence[]; sources: AskSource[]; dropped: number };
  result?: AskResult;
};

export function StoryAsk({
  kind,
  refId,
  suggestions,
}: {
  kind: "world" | "company";
  refId: string;
  suggestions: string[];
}) {
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const busy = entries.some((e) => !e.result);
  const nextId = useRef(1);

  async function submit(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    setQuestion("");
    const id = nextId.current++;
    const update = (f: (e: Entry) => Entry) => setEntries((all) => all.map((e) => (e.id === id ? f(e) : e)));
    setEntries((all) => [{ id, question: text, startedAt: Date.now(), steps: [] }, ...all]);
    const finish = (result: AskResult) => update((e) => ({ ...e, result, endedAt: Date.now() }));

    try {
      const res = await fetch("/api/ask-story", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ref: refId, question: text }),
      });
      if (!res.ok || !res.body)
        return finish({
          ok: false,
          error:
            res.status === 401 ? "Asking questions needs an invite: sign in first." : `Couldn't ask (${res.status}). Try again.`,
        });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let ended = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const raw of lines) {
          if (!raw.trim()) continue;
          const step = JSON.parse(raw) as StoryStep;
          if (step.step === "done") {
            ended = true;
            finish(toResult(step.result));
          } else if (step.step === "error") {
            ended = true;
            finish({ ok: false, error: `Something went wrong: ${step.error}` });
          } else {
            update((e) => ({
              ...e,
              steps: [...e.steps, step],
              facts:
                step.step === "checked"
                  ? {
                      blocks: step.blocks,
                      sources: step.sources,
                      dropped: step.dropped,
                    }
                  : e.facts,
            }));
          }
        }
      }
      if (!ended) finish({ ok: false, error: "The answer stopped part way. Try again." });
    } catch {
      finish({
        ok: false,
        error: "Lost the connection while answering. Try again.",
      });
    }
  }

  return (
    <section aria-labelledby="ask-story-h" className="mt-12">
      <SectionHeader
        id="ask-story-h"
        title="Ask about this story"
        sub="How it happened, what it could lead to, or anything else."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(question);
        }}
        className="panel space-y-3"
      >
        <label htmlFor="story-q" className="sr-only">
          Your question about this story
        </label>
        <textarea
          id="story-q"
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
          placeholder="e.g. How could this affect fuel prices?"
          className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--well,rgb(0_0_0/0.2))] px-4 py-3 text-base outline-none focus:border-[var(--accent)]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy || !question.trim()}
            className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-40"
          >
            {busy ? "Working…" : "Ask"}
          </button>
          <div role="group" aria-label="Suggested questions" className="concierge-examples contents">
            {HOTEL && <p>Or ask one of these</p>}
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => submit(s)}
                disabled={busy}
                className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </form>

      <div className="mt-6 space-y-6">
        {entries.map((e) => (
          <EntryView key={e.id} entry={e} />
        ))}
      </div>
    </section>
  );
}

function EntryView({ entry: e }: { entry: Entry }) {
  const anchor = `ask${e.id}`;
  if (!e.result) {
    // Still working: the live checklist, and the facts as soon as they pass the check.
    const partial: AskResult | null = e.facts
      ? {
          ok: true,
          sentences: e.facts.blocks,
          sources: e.facts.sources,
          personal: false,
          dropped: e.facts.dropped,
          latencyMs: 0,
          costUsd: 0,
        }
      : null;
    return (
      <div className="panel space-y-5" aria-busy="true">
        {!partial && <h3>{e.question}</h3>}
        <Progress entry={e} />
        {partial?.ok && (
          <div className="border-t border-[var(--border)] pt-5">
            <Answer question={e.question} r={partial} small anchor={anchor} pending />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="panel space-y-5">
      {e.result.ok ? (
        <Answer question={e.question} r={e.result} small anchor={anchor} />
      ) : (
        <>
          <h3>{e.question}</h3>
          <p className="text-sm text-[var(--text-secondary)]">{e.result.error}</p>
        </>
      )}
      {e.steps.length > 0 && (
        <details className="border-t border-[var(--border)] pt-3">
          <summary className="meta cursor-pointer select-none">How Sunday answered this</summary>
          <div className="mt-3">
            <Progress entry={e} />
          </div>
        </details>
      )}
    </div>
  );
}

type Row = {
  label: string;
  state: "done" | "active" | "todo";
  detail?: React.ReactNode;
};

function rows(e: Entry): Row[] {
  const get = <K extends StoryStep["step"]>(k: K) =>
    e.steps.find((s) => s.step === k) as Extract<StoryStep, { step: K }> | undefined;
  const sources = get("sources");
  const writing = get("writing");
  const checking = get("checking");
  const checked = get("checked");
  const thinking = get("thinking");
  const reviewing = get("reviewing");
  const reviewed = get("reviewed");
  const finished = !!e.result;
  const state = (started: boolean, done: boolean): Row["state"] =>
    done || (finished && started) ? "done" : started ? "active" : "todo";

  const out: Row[] = [
    {
      label: sources ? `Found ${sources.titles.length} sources` : "Gathering the story's sources",
      state: state(true, !!sources),
      detail: sources && <SourceChips titles={sources.titles} />,
    },
    {
      label: "Writing an answer from them",
      state: state(!!writing, !!checking),
    },
    {
      label: checking
        ? `Checking ${checking.count} sentence${checking.count === 1 ? "" : "s"} against the sources`
        : "Checking every sentence against the sources",
      state: state(!!checking, !!checked),
      detail: checked && (
        <span>
          {checked.kept} held up
          {checked.dropped > 0 ? ` · ${checked.dropped} removed` : ""}
        </span>
      ),
    },
    {
      label: "Thinking it through",
      state: state(!!thinking, !!reviewing || (finished && !!thinking)),
      detail: finished && thinking && !reviewing ? <span>Nothing to add beyond the facts</span> : undefined,
    },
  ];
  if (reviewing || !finished) {
    out.push({
      label: reviewing
        ? `Reviewing ${reviewing.count} reasoning sentence${reviewing.count === 1 ? "" : "s"}`
        : "Reviewing the reasoning",
      state: state(!!reviewing, !!reviewed),
      detail: reviewed && (
        <span>
          {reviewed.kept} kept
          {reviewed.dropped > 0 ? ` · ${reviewed.dropped} removed` : ""}
        </span>
      ),
    });
  }
  return out;
}

function Progress({ entry }: { entry: Entry }) {
  const seconds = useElapsed(entry.startedAt, entry.endedAt);
  return (
    <div>
      <ol className="space-y-2.5">
        {rows(entry).map((r) => (
          <li key={r.label.split(" ")[0] + r.label.length} className="flex gap-3">
            <StepIcon state={r.state} />
            <div className="min-w-0 flex-1">
              <p
                className={`text-[0.92rem] leading-snug ${r.state === "todo" ? "text-[var(--text-secondary)] opacity-60" : r.state === "active" ? "font-medium" : "text-[var(--text-secondary)]"}`}
              >
                {r.label}
                {r.state === "active" && "…"}
              </p>
              {r.detail && <div className="meta mt-1 flex-wrap">{r.detail}</div>}
            </div>
          </li>
        ))}
      </ol>
      <p className="meta mt-3 tabular-nums">
        {entry.endedAt ? `Took ${seconds} s` : `${seconds} s · usually about 30`}
      </p>
    </div>
  );
}

function SourceChips({ titles }: { titles: string[] }) {
  const shown = titles.slice(0, 5);
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {shown.map((t) => (
        <span
          key={t}
          className="max-w-[16rem] truncate rounded-full border border-[var(--border)] px-2 py-0.5 text-[0.72rem]"
          title={t}
        >
          {t}
        </span>
      ))}
      {titles.length > shown.length && (
        <span className="px-1 text-[0.72rem]">+{titles.length - shown.length} more</span>
      )}
    </span>
  );
}

function StepIcon({ state }: { state: Row["state"] }) {
  if (state === "done") {
    return (
      <span
        aria-label="done"
        className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"
      >
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden>
          <path
            d="M2.5 6.2 5 8.5 9.5 3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  if (state === "active") {
    return (
      <span
        aria-label="working"
        className="mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-[var(--accent)] border-t-transparent motion-safe:animate-spin"
      />
    );
  }
  return <span aria-label="to do" className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-[var(--border)]" />;
}

function useElapsed(start: number, end?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (end) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [end]);
  return Math.max(0, Math.round(((end ?? now) - start) / 1000));
}
