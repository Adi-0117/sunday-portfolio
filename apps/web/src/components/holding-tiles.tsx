"use client";

import { useState } from "react";

export type Tab = { key: string; label: string; count: number; content: React.ReactNode };

/** Segmented tabs over holding tiles (Funds / Stocks), like a wallet's asset switcher. */
export function HoldingTabs({ tabs }: { tabs: Tab[] }) {
  const shown = tabs.filter((t) => t.count > 0);
  const [active, setActive] = useState(shown[0]?.key);
  if (!shown.length) return null;
  const current = shown.find((t) => t.key === active) ?? shown[0];
  return (
    <div>
      {shown.length > 1 && (
        <div role="tablist" aria-label="Holdings" className="grid rounded-full border border-[var(--border)] bg-[var(--surface-1)] p-1" style={{ gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
          {shown.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={t.key === current.key}
              onClick={() => setActive(t.key)}
              className={`rounded-full py-2 text-sm transition-colors ${
                t.key === current.key
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
            </button>
          ))}
        </div>
      )}
      <div role="tabpanel" className="mt-3">
        {current.content}
      </div>
    </div>
  );
}
