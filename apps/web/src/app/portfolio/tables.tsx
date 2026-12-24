import { quantity, returnLabel, rupees, rupees2, share, signedRupees } from "@/lib/format";
import type { HoldingView } from "@/lib/portfolio";

// Every holding in detail. Both the classic page and the hotel's statement use these.

export function SectionTitle({ id, title, aside }: { id: string; title: string; aside?: string }) {
  return (
    <div className="section-head">
      <h2 id={id}>{title}</h2>
      {aside && <span className="label tabular-nums">{aside}</span>}
    </div>
  );
}

const th = "px-3 py-2 text-xs font-medium text-[var(--text-secondary)]";
const td = "px-3 py-3 align-top tabular-nums";

export function FundsTable({ funds }: { funds: HoldingView[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-[var(--surface-2)] text-left">
          <tr>
            <th className={th}>Fund</th>
            <th className={`${th} text-right`}>Put in</th>
            <th className={`${th} text-right`}>Worth now</th>
            <th className={`${th} text-right`}>Gain</th>
            <th className={`${th} text-right`}>Return</th>
            <th className={`${th} w-32`}>Share of portfolio</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {funds.map((f) => {
            const gain = f.invested !== null ? f.value - f.invested : null;
            const r = returnLabel(f.ret);
            return (
              <tr key={f.isin}>
                <td className="px-3 py-3 align-top">
                  <div className="font-medium">{f.name}</div>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {[f.plan, f.category?.replace(/^.*? - /, "")].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className={`${td} text-right`}>{f.invested !== null ? rupees(f.invested) : "—"}</td>
                <td className={`${td} text-right`}>
                  {rupees(f.value)}
                  <div className="text-xs text-[var(--text-secondary)]">
                    {quantity(f.units)} units × {rupees2(f.price)}
                  </div>
                </td>
                <td className={`${td} text-right`}>{gain !== null ? signedRupees(gain) : "—"}</td>
                <td className={`${td} text-right`} title={r.hint}>
                  {r.text}
                </td>
                <td className={td}>
                  <ShareBar weight={f.weight} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function StocksTable({ stocks }: { stocks: HoldingView[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-[var(--surface-2)] text-left">
          <tr>
            <th className={th}>Company</th>
            <th className={`${th} text-right`}>Shares</th>
            <th className={`${th} text-right`}>Price</th>
            <th className={`${th} text-right`}>Worth</th>
            <th className={`${th} w-32`}>Share of portfolio</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {stocks.map((s) => (
            <tr key={s.isin}>
              <td className="px-3 py-3 align-top">
                <div className="font-medium">{s.name}</div>
                <div className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">{s.symbol}</div>
              </td>
              <td className={`${td} text-right`}>{quantity(s.units)}</td>
              <td className={`${td} text-right`}>{rupees2(s.price)}</td>
              <td className={`${td} text-right`}>{rupees(s.value)}</td>
              <td className={td}>
                <ShareBar weight={s.weight} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One-series magnitude bar: a single hue, no legend needed, number always shown. */
function ShareBar({ weight }: { weight: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 rounded-full bg-[var(--surface-2)]">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(weight * 100, 1)}%`, background: "var(--series-1)" }}
        />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-[var(--text-secondary)]">
        {share(weight)}
      </span>
    </div>
  );
}
