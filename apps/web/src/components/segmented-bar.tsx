import { rupees, share } from "@/lib/format";

export type Segment = {
  key: string;
  label: string;
  value: number;
  /** CSS colour, normally a `var(--series-n)`. Colour follows the entity, never its rank. */
  color: string;
  /** Hatched fill for "no data" segments, so they never read as a real category. */
  hatched?: boolean;
};

/** Part-to-whole as one segmented bar, with a legend that doubles as direct labels. */
export function SegmentedBar({ segments }: { segments: Segment[] }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const visible = segments.filter((s) => s.value > 0);
  if (!visible.length) return <p className="text-sm text-[var(--text-secondary)]">Nothing to show yet.</p>;
  return (
    <figure>
      <div
        className="flex h-7 w-full gap-[2px]"
        role="img"
        aria-label={visible.map((s) => `${s.label} ${share(s.value / total)}`).join(", ")}
      >
        {visible.map((s, i) => (
          <div
            key={s.key}
            className="group relative h-full min-w-[6px]"
            style={{
              flexGrow: s.value / total,
              flexBasis: 0,
              background: s.hatched
                ? `repeating-linear-gradient(135deg, ${s.color} 0 2px, transparent 2px 7px)`
                : s.color,
              outline: s.hatched ? `1px solid ${s.color}` : undefined,
              outlineOffset: -1,
              borderTopLeftRadius: i === 0 ? 4 : 0,
              borderBottomLeftRadius: i === 0 ? 4 : 0,
              borderTopRightRadius: i === visible.length - 1 ? 4 : 0,
              borderBottomRightRadius: i === visible.length - 1 ? 4 : 0,
            }}
          >
            <div
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs shadow-lg group-hover:block"
            >
              <div className="font-medium text-[var(--text-primary)]">{s.label}</div>
              <div className="tabular-nums text-[var(--text-secondary)]">
                {rupees(s.value)} · {share(s.value / total)}
              </div>
            </div>
          </div>
        ))}
      </div>
      <figcaption>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {visible.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-sm"
                style={{
                  background: s.hatched
                    ? `repeating-linear-gradient(135deg, ${s.color} 0 1.5px, transparent 1.5px 4px)`
                    : s.color,
                  outline: s.hatched ? `1px solid ${s.color}` : undefined,
                }}
              />
              <span className="text-[var(--text-primary)]">{s.label}</span>
              <span className="tabular-nums text-[var(--text-secondary)]">
                {share(s.value / total)} · {rupees(s.value)}
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
