"use client";

// Connect Gmail (a popup that asks for the PAN, then hands over to Google), "Check now",
// and the first check that runs by itself right after connecting.

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { GmailSyncResult } from "@/app/api/gmail/sync/route";
import { Modal, ModalHeader } from "@/components/modal";

const strong = "font-medium text-[var(--text-primary)]";

export function ConnectGmail({ label = "Connect Gmail", primary = true }: { label?: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          primary
            ? "rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--on-accent)]"
            : "rounded-md border border-[var(--accent)] px-3 py-1.5 font-medium text-[var(--accent)]"
        }
      >
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy="gmail-title">
        <ModalHeader id="gmail-title" eyebrow="Automatic updates" title="Connect Gmail" onClose={() => setOpen(false)} />
        <p className="mt-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2.5 text-sm">
          <span className={strong}>Use the Gmail account your stock statements arrive at</span>
          <span className="text-[var(--text-secondary)]">
            {" "}
            (the email your broker and CDSL or NSDL have on file). It can be different from the one you signed in with.
          </span>
        </p>
        <div className="mt-4 space-y-3 text-sm text-[var(--text-secondary)]">
          <p>
            Every month CDSL or NSDL emails you a statement of everything you hold. With Gmail connected, Sunday picks it
            up by itself, now and every month, so you never upload again.
          </p>
          <ul className="space-y-1.5">
            <li>
              <span className={strong}>Only statements are read:</span> emails from CDSL, NSDL, CAMS and KFintech, plus
              Groww&apos;s monthly statement and Zerodha&apos;s contract notes (so a trade shows the same evening), and only if Google confirms they really
              came from them. Nothing else is opened or kept.
            </li>
            <li>
              <span className={strong}>Disconnect any time</span> from Portfolio; Sunday&apos;s access is removed at Google
              and everything it kept for this is deleted.
            </li>
          </ul>
        </div>
        <form
          action="/api/gmail/connect"
          method="post"
          className="mt-5 space-y-3 border-t border-[var(--border)] pt-5 text-sm text-[var(--text-secondary)]"
        >
          <label className="block space-y-1.5">
            <span className="label">Your PAN</span>
            <input
              name="pan"
              required
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]"
              placeholder="10 characters, as on your PAN card"
              className="w-full rounded-md border border-[var(--border)] bg-[var(--well,rgb(0_0_0/0.2))] px-3 py-1.5 uppercase tracking-wider text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </label>
          <p>
            The statements are locked with your PAN. Sunday stores it encrypted and uses it only to open them; it never
            appears in your portfolio.
          </p>
          <p>
            Next, Google asks you to <span className={strong}>pick that account</span> and to allow Sunday to{" "}
            <span className={strong}>read your email</span>. While Sunday is new, Google may first say it{" "}
            <span className={strong}>hasn&apos;t verified this app</span>: tap <span className={strong}>Advanced</span>, then{" "}
            <span className={strong}>Go to Sunday</span>.
          </p>
          <button type="submit" className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--on-accent)]">
            Continue to Google
          </button>
        </form>
      </Modal>
    </>
  );
}

/** "Check now", and the automatic first check when the page opens with ?gmail=connected. */
export function GmailCheck({ auto }: { auto: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const started = useRef(false);

  const check = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    try {
      const out = (await (await fetch("/api/gmail/sync", { method: "POST" })).json()) as GmailSyncResult;
      if (out.ok) {
        const n = out.imported?.length ?? 0;
        setMsg({ ok: true, text: n ? `Found ${n} new statement${n > 1 ? "s" : ""}. Your portfolio is up to date.` : "No new statements since the last check." });
      } else setMsg({ ok: false, text: out.error });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Lost the connection. Try again." });
    } finally {
      setBusy(false);
    }
  }, [router]);

  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    router.replace(path, { scroll: false }); // drop ?gmail=connected so a reload doesn't check again
    void check();
  }, [auto, check, path, router]);

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={check}
        disabled={busy}
        className="rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-1.5 font-medium hover:bg-[var(--surface-2)] disabled:opacity-50"
      >
        {busy ? "Checking your email…" : "Check now"}
      </button>
      {msg && (
        <span role="status" className={msg.ok ? "text-[var(--text-secondary)]" : "text-[var(--tone-down)]"}>
          {msg.text}
        </span>
      )}
    </span>
  );
}
