import type { PortfolioView } from "@/lib/portfolio";
import { rupees, share } from "@/lib/format";

// Colour follows the asset class (never its rank), in the validated categorical order.
const SERIES_VAR: Record<string, string> = {
  equity_funds: "var(--series-1)",
  stocks: "var(--series-2)",
  debt_funds: "var(--series-3)",
  hybrid_funds: "var(--series-4)",
  other: "var(--series-5)",
};

/** Part-to-whole as one segmented bar, with a legend that doubles as the direct labels. */
export function AllocationBar({ allocation }: { allocation: PortfolioView["allocation"] }) {
  return (
    <figure className="viz-root">
      <div
        className="flex h-7 w-full gap-[2px]"
        role="img"
        aria-label={allocation.map((a) => `${a.label} ${share(a.weight)}`).join(", ")}
      >
        {allocation.map((a, i) => (
          <div
            key={a.key}
            className="group relative h-full min-w-[6px]"
            style={{
              flexGrow: a.weight,
              flexBasis: 0,
              background: SERIES_VAR[a.key],
              borderTopLeftRadius: i === 0 ? 4 : 0,
              borderBottomLeftRadius: i === 0 ? 4 : 0,
              borderTopRightRadius: i === allocation.length - 1 ? 4 : 0,
              borderBottomRightRadius: i === allocation.length - 1 ? 4 : 0,
            }}
          >
            <div
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs shadow-lg group-hover:block"
            >
              <div className="font-medium text-[var(--text-primary)]">{a.label}</div>
              <div className="tabular-nums text-[var(--text-secondary)]">
                {rupees(a.value)} · {share(a.weight)}
              </div>
            </div>
          </div>
        ))}
      </div>
      <figcaption>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {allocation.map((a) => (
            <li key={a.key} className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-sm"
                style={{ background: SERIES_VAR[a.key] }}
              />
              <span className="text-[var(--text-primary)]">{a.label}</span>
              <span className="tabular-nums text-[var(--text-secondary)]">
                {share(a.weight)} · {rupees(a.value)}
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
