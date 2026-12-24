import type { ReactNode } from "react";

import { Glossed } from "@/components/glossary";
import { HoldingTabs } from "@/components/holding-tiles";
import { Sparkline } from "@/components/sparkline";
import { ValueChart } from "@/components/value-chart";
import { displayName, pct, returnLabel, rupees, share, shortDate, signedRupees } from "@/lib/format";
import type { PortfolioHistory, Spark } from "@/lib/history-data";
import type { HoldingView, PortfolioView } from "@/lib/portfolio";

import { SheetLink } from "@/hotel/sheet-link";

import { AllocationBar } from "./allocation-bar";
import { FundsTable, SectionTitle, StocksTable } from "./tables";

/** What the total adds up from, and when each part was priced: funds and stocks have different days. */
export function TotalParts({ p }: { p: PortfolioView }) {
  const parts: [name: string, worth: number, priced: string | null][] = [
    ["Funds", p.fundsValue, p.funds.length ? p.fundsPriceDate : null],
    ["Stocks", p.stocks.reduce((s, x) => s + x.value, 0), p.stocks.length ? p.stocksPriceDate : null],
  ];
  return (
    <dl className="statement-parts">
      {parts.map(
        ([name, worth, priced]) =>
          priced && (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="tabular-nums">{rupees(worth)}</dd>
              <dd className="statement-priced">priced {shortDate(priced)}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** The hotel's Portfolio: one statement, read from the top down. Same figures as the classic page. */
export function Statement({ p, history, update }: { p: PortfolioView; history: PortfolioHistory; update: ReactNode }) {
  const gain = p.fundsValue - p.fundsInvested;
  const ret = returnLabel(p.fundsReturn);
  const stocksValue = p.stocks.reduce((s, x) => s + x.value, 0);
  // A fund with no purchase record still counts as worth something, so say the gain is incomplete.
  const unknown = p.funds.filter((f) => f.invested === null).length;

  return (
    <>
      {p.isDemo && (
        <p className="statement-date">
          <strong>Demo portfolio.</strong> Every fund, stock and number here is made up.
        </p>
      )}
      {update && <div className="statement-tools">{update}</div>}

      <section aria-labelledby="total-h">
        <h2 id="total-h" className="label">
          Total value
        </h2>
        <p className="statement-total">{rupees(p.totalValue)}</p>
        <TotalParts p={p} />
      </section>

      {p.funds.length > 0 && (
        <section aria-labelledby="funds-only-h" className="mt-6">
          <h2 id="funds-only-h" className="mb-3">
            Funds only
          </h2>
          <dl className="statement-figures">
            <Figure label="Funds worth now" value={rupees(p.fundsValue)} />
            <Figure label="Put into funds" value={rupees(p.fundsInvested)} />
            <Figure
              label={gain < 0 ? "Loss since you started" : "Gain since you started"}
              value={signedRupees(gain)}
              hint={p.fundsInvested > 0 ? `${pct(gain / p.fundsInvested)} on what you put in` : undefined}
              tone={gain < 0 ? "down" : "up"}
            />
            <Figure label={p.fundsReturn?.annualised ? "Yearly return" : "Return so far"} value={ret.text} hint={ret.hint} />
          </dl>
          {(p.stocks.length > 0 || unknown > 0) && (
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              {p.stocks.length > 0 && "Stocks have no purchase history here, so they are left out of these four figures. "}
              {unknown > 0 &&
                `${unknown} ${unknown === 1 ? "fund has" : "funds have"} no purchase record, so what you put in and the gain are incomplete.`}
            </p>
          )}
        </section>
      )}

      {p.funds.length > 0 && (
        <section aria-labelledby="chart-h" className="statement-chart">
          <h2 id="chart-h" className="mb-3">
            Your funds over time
          </h2>
          {history.funds.length > 2 ? (
            <ValueChart points={history.funds} />
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">The chart appears once there is some price history.</p>
          )}
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Stock prices only go back a few weeks, so the chart shows funds.
          </p>
        </section>
      )}

      <section aria-labelledby="alloc-h" className="statement-allocation">
        <h2 id="alloc-h" className="mb-3">
          Where the money sits
        </h2>
        <AllocationBar allocation={p.allocation} />
      </section>

      <section aria-labelledby="holdings-h" className="statement-holdings">
        <h2 id="holdings-h" className="mb-3">
          Holdings
        </h2>
        <HoldingTabs
          tabs={[
            { key: "funds", label: "Funds", count: p.funds.length, content: <Rows items={p.funds} sparks={history.sparks} /> },
            { key: "stocks", label: "Stocks", count: p.stocks.length, content: <Rows items={p.stocks} sparks={history.sparks} /> },
          ]}
        />
      </section>

      <details id="all-holdings" className="statement-tables group">
        <summary className="flex min-h-11 list-none items-center justify-between gap-4 font-semibold">
          Every holding in detail
          <span aria-hidden className="transition-transform group-open:rotate-180">
            ⌄
          </span>
        </summary>
        <div className="mt-5 space-y-8">
          {p.funds.length > 0 && (
            <section aria-labelledby="funds-h">
              <SectionTitle id="funds-h" title={`Mutual funds · ${p.funds.length}`} aside={rupees(p.fundsValue)} />
              <FundsTable funds={p.funds} />
            </section>
          )}
          {p.stocks.length > 0 && (
            <section aria-labelledby="stocks-h">
              <SectionTitle id="stocks-h" title={`Stocks · ${p.stocks.length}`} aside={rupees(stocksValue)} />
              <StocksTable stocks={p.stocks} />
              {p.stocksPriceDate && (
                <p className="mt-2 text-sm text-[var(--text-secondary)]">Stock prices as of {shortDate(p.stocksPriceDate)}.</p>
              )}
            </section>
          )}
        </div>
      </details>

      {p.firstInvested && !p.fundsReturn?.annualised && (
        <p className="statement-notes text-sm text-[var(--text-secondary)]">
          <Glossed
            text={`Your first investment was on ${shortDate(p.firstInvested)}. Under a year, a yearly rate would exaggerate (+6% in 5 months reads as "15% a year"), so returns show as an absolute return until XIRR makes sense, the same way fund factsheets do it.`}
          />
        </p>
      )}

      <p className="statement-close">
        <SheetLink href="/home">Close Portfolio</SheetLink>
      </p>
    </>
  );
}

function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "up" | "down" }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="mt-1 tabular-nums" data-tone={tone}>
        {value}
      </dd>
      {hint && <dd className="statement-hint">{hint}</dd>}
    </div>
  );
}

function Rows({ items, sparks }: { items: HoldingView[]; sparks: Record<string, Spark> }) {
  return (
    <ul>
      {items.map((h) => {
        const spark = sparks[h.isin];
        const fund = h.kind === "fund";
        const kind = fund ? h.category?.replace(/^.*? - /, "").replace(/ Fund$/, "") : h.symbol;
        const move = fund
          ? h.ret && { value: h.ret.value, text: `${returnLabel(h.ret).text} ${h.ret.annualised ? "" : "so far"}` }
          : spark?.change && { value: spark.change.pct, text: `${pct(spark.change.pct)} in 30 days` };
        const color = (move?.value ?? 0) >= 0 ? "var(--tone-up)" : "var(--tone-down)";
        return (
          <li key={h.isin} className="holding-row">
            <div className="holding-name">
              <span>{displayName(h.name)}</span>
              {kind && <small>{kind}</small>}
            </div>
            {spark?.points.length > 1 && <Sparkline points={spark.points} className="holding-spark" color={color} />}
            <div className="holding-worth tabular-nums">
              <span>{rupees(h.value)}</span>
              <small>{share(h.weight)} of everything</small>
            </div>
            <div className="holding-move tabular-nums" style={move ? { color } : undefined}>
              {move ? move.text : fund ? "No return yet" : "No price change yet"}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
