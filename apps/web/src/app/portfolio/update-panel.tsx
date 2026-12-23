"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/modal";

/**
 * One line on Portfolio: how fresh the data is, and one Update button. The button opens a
 * popup with every source inside (Zerodha, statements, Gmail), passed in as children. It
 * opens by itself when a source has just reported back (?kite= or ?gmail= on the URL).
 */
export function UpdatePanel({
  summary,
  stale,
  autoOpen,
  children,
}: {
  summary: React.ReactNode;
  stale: boolean;
  autoOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(autoOpen);
  return (
    <section aria-label="Your data" className="update-line">
      <span className="text-[var(--text-secondary)]">{summary}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`rounded-md border px-3.5 py-1.5 text-sm font-medium ${
          stale
            ? "border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            : "border-[var(--border)] bg-[var(--surface-2)] hover:border-[rgb(236_230_220/0.25)]"
        }`}
      >
        Update
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy="update-h">
        <ModalHeader id="update-h" eyebrow="Your data" title="Update your portfolio" onClose={() => setOpen(false)} />
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Each source updates its own part. Refresh whichever is out of date.
        </p>
        <div className="sources mt-5">{children}</div>
      </Modal>
    </section>
  );
}
