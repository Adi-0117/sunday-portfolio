"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useTransition } from "react";

import { getLearned, getTermExample, markLearned, reviewTerm, type LearnedState } from "@/app/actions/glossary";
import { GLOSSARY_BY_SLUG } from "@/lib/glossary";
import { segment } from "@/lib/glossary-match";

// ---------------------------------------------------------------- learned state

type Ctx = {
  state: LearnedState;
  learn: (slug: string) => void;
  review: (slug: string, knew: boolean) => void;
};

const GlossaryCtx = createContext<Ctx | null>(null);
const LOCAL_KEY = "sunday:learned";
const INTERVALS = [1, 3, 7, 16, 35, 90];

function localSave(terms: LearnedState["terms"]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(terms));
  } catch {
    /* private mode: progress just won't persist */
  }
}

export function GlossaryProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<LearnedState>({ mode: "local", terms: {} });

  useEffect(() => {
    getLearned()
      .then((s) => {
        if (s.mode === "local") {
          const saved: LearnedState["terms"] = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}");
          const now = Date.now();
          for (const t of Object.values(saved)) t.due = !!t.nextReviewAt && Date.parse(t.nextReviewAt) <= now;
          setState({ mode: "local", terms: saved });
        } else setState(s);
      })
      .catch(() => {});
  }, []);

  const learn = useCallback(
    (slug: string) => {
      if (state.mode === "db") {
        markLearned(slug).then(setState).catch(() => {});
        return;
      }
      const day = new Date(Date.now() + 86_400_000).toISOString();
      const terms = { ...state.terms, [slug]: { learnedAt: new Date().toISOString(), nextReviewAt: day, reviewCount: 0, due: false } };
      localSave(terms);
      setState({ mode: "local", terms });
    },
    [state],
  );

  const review = useCallback(
    (slug: string, knew: boolean) => {
      if (state.mode === "db") {
        reviewTerm(slug, knew).then(setState).catch(() => {});
        return;
      }
      const prev = state.terms[slug];
      const count = knew ? Math.min((prev?.reviewCount ?? 0) + 1, INTERVALS.length - 1) : 0;
      const next = new Date(Date.now() + (knew ? INTERVALS[count] : 1) * 86_400_000).toISOString();
      const terms = { ...state.terms, [slug]: { learnedAt: prev?.learnedAt ?? new Date().toISOString(), nextReviewAt: next, reviewCount: count, due: false } };
      localSave(terms);
      setState({ mode: "local", terms });
    },
    [state],
  );

  return <GlossaryCtx.Provider value={{ state, learn, review }}>{children}</GlossaryCtx.Provider>;
}

export function useGlossary(): Ctx {
  const c = useContext(GlossaryCtx);
  if (!c) throw new Error("useGlossary outside GlossaryProvider");
  return c;
}

// ---------------------------------------------------------------- inline terms

/** Text with its finance terms underlined; tap one for a plain explanation. */
export function Glossed({ text, skip }: { text: string; skip?: string[] }) {
  const segs = segment(text, undefined, new Set(skip));
  return (
    <>
      {segs.map((s, i) => (s.slug ? <Term key={i} slug={s.slug} label={s.text} /> : <span key={i}>{s.text}</span>))}
    </>
  );
}

export function Term({ slug, label }: { slug: string; label?: string }) {
  const entry = GLOSSARY_BY_SLUG.get(slug);
  const { state } = useGlossary();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!entry) return <>{label}</>;
  const learned = !!state.terms[slug]?.learnedAt;
  return (
    <span ref={ref} className="relative inline">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={`cursor-help underline decoration-dotted underline-offset-4 ${
          learned ? "decoration-[var(--text-secondary)]" : "decoration-[var(--series-1)] decoration-2"
        }`}
      >
        {label ?? entry.term}
      </button>
      {open && <TermCard id={id} slug={slug} onClose={() => setOpen(false)} />}
    </span>
  );
}

function TermCard({ id, slug, onClose }: { id: string; slug: string; onClose: () => void }) {
  const entry = GLOSSARY_BY_SLUG.get(slug)!;
  const { state, learn } = useGlossary();
  const [example, setExample] = useState<string | null | undefined>(undefined);
  const [, startTransition] = useTransition();
  const learned = !!state.terms[slug]?.learnedAt;

  useEffect(() => {
    startTransition(async () => {
      try {
        setExample(await getTermExample(slug));
      } catch {
        setExample(null);
      }
    });
  }, [slug]);

  return (
    <span
      id={id}
      role="dialog"
      aria-label={entry.term}
      className="absolute left-0 top-full z-30 mt-2 block w-80 max-w-[85vw] rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 text-left text-sm font-normal not-italic text-[var(--text-primary)] shadow-xl"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{entry.term}</span>
        <button type="button" onClick={onClose} className="text-xs text-[var(--text-secondary)]" aria-label="Close">
          ✕
        </button>
      </span>
      <span className="mt-1.5 block leading-relaxed">{entry.definition}</span>
      {example === undefined ? (
        <span className="mt-3 block h-10 animate-pulse rounded-md bg-[var(--surface-2)]" />
      ) : example ? (
        <span className="mt-3 block rounded-md bg-[var(--surface-2)] px-3 py-2 leading-relaxed">
          <span className="block text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
            In your portfolio
          </span>
          {example}
        </span>
      ) : null}
      <span className="mt-3 flex items-center justify-between">
        {learned ? (
          <span className="text-xs text-[var(--text-secondary)]">✓ Learned: it&apos;ll come back for review</span>
        ) : (
          <button
            type="button"
            onClick={() => learn(slug)}
            className="rounded-md bg-[var(--text-primary)] px-3 py-1.5 text-xs font-medium text-[var(--surface-1)]"
          >
            Got it
          </button>
        )}
        <Link href="/learn" className="text-xs text-[var(--text-secondary)] underline">
          All terms
        </Link>
      </span>
    </span>
  );
}
