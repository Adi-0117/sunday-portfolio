import { SegmentedBar } from "@/components/segmented-bar";
import type { PortfolioView } from "@/lib/portfolio";

// Colour follows the asset class, in the validated categorical order. Debt is aqua here
// and on the Companies page, so the same thing keeps the same colour across the app.
const SERIES_VAR: Record<string, string> = {
  equity_funds: "var(--series-1)",
  stocks: "var(--series-2)",
  debt_funds: "var(--series-3)",
  hybrid_funds: "var(--series-4)",
  other: "var(--series-5)",
};

export function AllocationBar({ allocation }: { allocation: PortfolioView["allocation"] }) {
  return (
    <SegmentedBar
      segments={allocation.map((a) => ({
        key: a.key,
        label: a.label,
        value: a.value,
        color: SERIES_VAR[a.key],
      }))}
    />
  );
}
