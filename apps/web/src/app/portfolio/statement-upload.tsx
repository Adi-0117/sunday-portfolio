"use client";

// Upload a CAMS / KFintech (or CDSL / NSDL) statement PDF. The password is sent with it and
// kept nowhere: not in state after sending, not in the URL, never logged.

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { StatementResult } from "@/app/api/statement/route";

export function StatementUpload({ nudge }: { nudge: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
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
      if (out.ok) {
        setOpen(false);
        router.refresh();
      }
    } catch {
      setResult({ ok: false, error: "Lost the connection while uploading. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`rounded-md border px-3 py-1.5 font-medium ${nudge ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)]"}`}
        aria-expanded={open}
      >
        {open ? "Close" : "Upload statement"}
      </button>
      {(open || result) && (
        <div className="basis-full space-y-3 border-t border-[var(--border)] pt-3">
          {open && (
            <form ref={form} onSubmit={upload} className="space-y-3">
              <p className="text-[var(--text-secondary)]">
                Get a <strong className="text-[var(--text-primary)]">detailed</strong> CAS (with transactions) from
                camsonline.com → Statements → CAS. It arrives by email as a PDF with the password you chose. The PDF is
                read once and thrown away; only your holdings and transactions are kept, without PAN, folio or contact
                details.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  name="file"
                  type="file"
                  accept="application/pdf,.pdf"
                  required
                  className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-md file:border file:border-[var(--border)] file:bg-[var(--surface-1)] file:px-3 file:py-1.5 file:text-[var(--text-primary)]"
                />
                <input
                  name="password"
                  type="password"
                  required
                  maxLength={64}
                  autoComplete="off"
                  placeholder="Statement password"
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
              {busy && (
                <p className="meta">Reading the statement and rebuilding your portfolio (up to a minute)…</p>
              )}
            </form>
          )}
          {result && (
            <p role="status" className={result.ok ? "text-[var(--text-secondary)]" : "text-[var(--tone-down)]"}>
              {result.ok
                ? `Statement of ${result.as_of} added: ${result.funds} funds${result.stocks ? `, ${result.stocks} stocks` : ""}. Your portfolio is up to date.`
                : result.error}
            </p>
          )}
        </div>
      )}
    </>
  );
}
