"use client";

// Getting a statement in: a popup per kind (stocks from the depository, funds from CAMS)
// with the official page to get it from, the password, and the upload. The password is
// sent with the PDF and kept nowhere: not in state after sending, not in the URL, never logged.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { StatementResult } from "@/app/api/statement/route";

type Kind = "stocks" | "funds";

const CARDS: { kind: Kind; title: string; body: string }[] = [
  {
    kind: "stocks",
    title: "Stocks, from any broker",
    body: "Your demat statement (CAS) from CDSL or NSDL. It lists every share you hold, whichever app you bought it through.",
  },
  {
    kind: "funds",
    title: "Mutual funds",
    body: "The CAS from CAMS. One statement covers every fund house, whether you invest through Groww, Kite or the fund itself.",
  },
];

/** The two cards on a new person's Portfolio; each opens its own popup. */
export function StatementCards() {
  const [kind, setKind] = useState<Kind | null>(null);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {CARDS.map((c) => (
          <button
            key={c.kind}
            type="button"
            onClick={() => setKind(c.kind)}
            className="group rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-left transition-colors hover:border-[var(--accent)] focus-visible:border-[var(--accent)] focus-visible:outline-none"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="font-medium">{c.title}</span>
              <span className="text-sm text-[var(--accent)] transition-transform group-hover:translate-x-0.5" aria-hidden>
                Add →
              </span>
            </span>
            <span className="mt-1 block text-sm text-[var(--text-secondary)]">{c.body}</span>
          </button>
        ))}
      </div>
      <StatementDialog kind={kind} onKind={setKind} onClose={() => setKind(null)} />
    </>
  );
}

/** The button on the statements bar, for people who already have a portfolio. */
export function StatementUpload({ nudge }: { nudge: boolean }) {
  const [kind, setKind] = useState<Kind | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => setKind("stocks")}
        className={`rounded-md border px-3 py-1.5 font-medium ${nudge ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)]"}`}
      >
        Upload statement
      </button>
      <StatementDialog kind={kind} onKind={setKind} onClose={() => setKind(null)} />
    </>
  );
}

function StatementDialog({
  kind,
  onKind,
  onClose,
}: {
  kind: Kind | null;
  onKind: (k: Kind) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (kind && !d.open) d.showModal();
    if (!kind && d.open) d.close();
  }, [kind]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()} // a click on the backdrop
      aria-labelledby="statement-title"
      className="m-auto w-[calc(100%-1.5rem)] max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-0 text-[var(--text-primary)] shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      {kind && (
        <div className="max-h-[85dvh] overflow-y-auto p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="label">Add a statement</p>
              <h2 id="statement-title" className="mt-1 font-display text-xl">
                {kind === "stocks" ? "Your stocks" : "Your mutual funds"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full border border-[var(--border)] px-2.5 py-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              ✕
            </button>
          </div>

          <div role="tablist" aria-label="Statement type" className="mt-4 inline-flex rounded-full border border-[var(--border)] p-0.5 text-sm">
            {(["stocks", "funds"] as const).map((k) => (
              <button
                key={k}
                role="tab"
                type="button"
                aria-selected={kind === k}
                onClick={() => onKind(k)}
                className={`rounded-full px-3.5 py-1 ${kind === k ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
              >
                {k === "stocks" ? "Stocks" : "Mutual funds"}
              </button>
            ))}
          </div>

          {kind === "stocks" ? <StocksSteps /> : <FundsSteps />}
          <UploadForm key={kind} kind={kind} onDone={onClose} />
        </div>
      )}
    </dialog>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-[var(--border)] text-xs tabular-nums text-[var(--text-secondary)]">
        {n}
      </span>
      <div className="min-w-0 space-y-2 text-sm text-[var(--text-secondary)]">{children}</div>
    </li>
  );
}

function Go({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent)] px-3 py-1.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
    >
      {children} <span aria-hidden>↗</span>
    </a>
  );
}

const strong = "font-medium text-[var(--text-primary)]";

function StocksSteps() {
  return (
    <ol className="mt-5 space-y-4">
      <Step n={1}>
        <p>
          Find your demat ID in your broker&apos;s app (profile or account details). <span className={strong}>16 digits</span> means
          CDSL, which most apps use (Zerodha, Groww, Upstox, Angel One). <span className={strong}>Starts with &ldquo;IN&rdquo;</span> means NSDL.
        </p>
      </Step>
      <Step n={2}>
        <p>
          <span className={strong}>CDSL:</span> enter your PAN, demat ID and date of birth, then the OTP sent to your phone,
          and tap <span className={strong}>Download CAS</span>. It downloads straight away.
        </p>
        <Go href="https://www.cdslindia.com/CAS/LoginCAS.aspx">Open CDSL</Go>
        <p>
          <span className={strong}>NSDL:</span> sign in to NSDL&apos;s IDeAS service and download your e-CAS (first time, it
          asks you to register).
        </p>
        <Go href="https://eservices.nsdl.com/">Open NSDL IDeAS</Go>
      </Step>
      <Step n={3}>
        <p>
          The PDF&apos;s password is your <span className={strong}>PAN in capitals</span>. Upload it below.
        </p>
      </Step>
    </ol>
  );
}

function FundsSteps() {
  return (
    <ol className="mt-5 space-y-4">
      <Step n={1}>
        <p>Open CAMS&apos;s statement page. One request covers funds at every fund house (CAMS and KFintech).</p>
        <Go href="https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement">Open CAMS</Go>
      </Step>
      <Step n={2}>
        <p>
          Choose <span className={strong}>Detailed</span> (the summary leaves out what you paid, so returns can&apos;t be worked
          out), the <span className={strong}>earliest start date</span> it allows, and your PAN and the email your funds use.
          You pick the PDF&apos;s password there.
        </p>
      </Step>
      <Step n={3}>
        <p>
          CAMS emails it, usually within 15 minutes. You can close this and come back: upload it below with the password you
          chose.
        </p>
      </Step>
    </ol>
  );
}

function UploadForm({ kind, onDone }: { kind: Kind; onDone: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StatementResult | null>(null);
  const form = useRef<HTMLFormElement>(null);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setResult(null);
    const data = new FormData(e.currentTarget);
    form.current?.reset(); // the password leaves the page's inputs straight away
    try {
      const res = await fetch("/api/statement", { method: "POST", body: data });
      const out = (await res.json()) as StatementResult;
      setResult(out);
      if (out.ok) router.refresh();
    } catch {
      setResult({ ok: false, error: "Lost the connection while uploading. Try again." });
    } finally {
      setBusy(false);
    }
  }

  if (result?.ok) {
    return (
      <div role="status" className="mt-6 space-y-3 border-t border-[var(--border)] pt-5 text-sm">
        <p>
          <span className={strong}>Added.</span>{" "}
          <span className="text-[var(--text-secondary)]">
            Statement of {result.as_of}: {result.funds} funds{result.stocks ? `, ${result.stocks} stocks` : ""}. Your
            portfolio is up to date.
          </span>
        </p>
        <button type="button" onClick={onDone} className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--on-accent)]">
          Done
        </button>
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={upload} className="mt-6 space-y-3 border-t border-[var(--border)] pt-5 text-sm">
      <p className="label">Upload the {kind === "stocks" ? "CDSL or NSDL" : "CAMS"} PDF</p>
      <input
        name="file"
        type="file"
        accept="application/pdf,.pdf"
        required
        className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-[var(--border)] file:bg-[var(--surface-2)] file:px-3 file:py-1.5 file:text-[var(--text-primary)]"
      />
      <div className="flex flex-wrap gap-2">
        <input
          name="password"
          type="password"
          required
          maxLength={64}
          autoComplete="off"
          placeholder={kind === "stocks" ? "PAN in capitals" : "The password you chose"}
          className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-black/20 px-3 py-1.5 outline-none focus:border-[var(--accent)]"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--on-accent)] disabled:opacity-50"
        >
          {busy ? "Reading…" : "Upload"}
        </button>
      </div>
      {busy && <p className="meta">Reading the statement and rebuilding your portfolio (up to a minute)…</p>}
      {result && !result.ok && (
        <p role="alert" className="text-[var(--tone-down)]">
          {result.error}
        </p>
      )}
      <p className="text-xs text-[var(--text-secondary)]">
        The PDF is read once in memory and never stored. Sunday keeps only what you hold, with no PAN, folio or account numbers.
      </p>
    </form>
  );
}
