"use client";

// A popup on the native <dialog>: Esc closes it, focus stays inside, a click on the
// backdrop closes it. Shared by the statement and Connect Gmail popups.

import { useEffect, useRef } from "react";

export function Modal({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={labelledBy}
      className="m-auto w-[calc(100%-1.5rem)] max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-0 text-[var(--text-primary)] shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      {open && <div className="max-h-[85dvh] overflow-y-auto p-5 sm:p-6">{children}</div>}
    </dialog>
  );
}

export function ModalHeader({ id, eyebrow, title, onClose }: { id: string; eyebrow: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="label">{eyebrow}</p>
        <h2 id={id} className="mt-1 font-display text-xl">
          {title}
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
  );
}
