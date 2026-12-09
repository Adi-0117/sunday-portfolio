import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { currentSlug } from "@/lib/auth";
import { Freshness } from "@/components/freshness";
import { Glossed } from "@/components/glossary";
import {
  pct,
  quantity,
  returnLabel,
  rupees,
  rupees2,
  share,
  shortDate,
  signedRupees,
} from "@/lib/format";
import { getPortfolio, type HoldingView } from "@/lib/portfolio";

import { AllocationBar } from "./allocation-bar";
import { ZerodhaBar } from "./zerodha-bar";

export const metadata: Metadata = { title: "Portfolio · Sunday" };

export default function PortfolioPage({ searchParams }: PageProps<"/portfolio">) {
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">What do I actually own?</h1>
        <div className="mt-1">
          <Freshness />
        </div>
      </header>
      <Suspense fallback={<PortfolioSkeleton />}>
        <PortfolioContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function PortfolioContent({ searchParams }: { searchParams: PageProps<"/portfolio">["searchParams"] }) {
  await connection(); // personal data: always read fresh, never prerendered
  const slug = await currentSlug();
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const p = await getPortfolio(slug);
  if (!p) return <EmptyState slug={slug} />;

  const gain = p.fundsValue - p.fundsInvested;
  const ret = returnLabel(p.fundsReturn);

  return (
    <div className="space-y-10">
      {!p.isDemo && <ZerodhaBar slug={slug} outcome={one(q.kite)} msg={one(q.msg)} />}
      {p.isDemo && (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          You&apos;re looking at a <strong className="text-[var(--text-primary)]">demo portfolio</strong>.
          Every fund, stock and number here is synthetic.
        </p>
      )}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Total value"
          value={rupees(p.totalValue)}
          note={p.fundsPriceDate ? `Funds priced ${shortDate(p.fundsPriceDate)}` : undefined}
        />
        <Stat label="Put into funds" value={rupees(p.fundsInvested)} note="Your own cash, net of withdrawals" />
        <Stat
          label="Fund gain"
          value={signedRupees(gain)}
          note={p.fundsInvested ? `${pct(gain / p.fundsInvested)} on what you put in` : undefined}
        />
        <Stat
          label={p.fundsReturn?.annualised ? "Fund return (XIRR)" : "Fund return so far"}
          value={ret.text}
          note={ret.hint}
        />
      </section>

      {p.firstInvested && !p.fundsReturn?.annualised && (
        <p className="-mt-6 text-sm text-[var(--text-secondary)]">
          <Glossed
            text={`Your first investment was on ${shortDate(p.firstInvested)}. Under a year, a yearly rate would exaggerate (+6% in 5 months reads as "15% a year"), so returns show as an absolute return until XIRR makes sense, the same way fund factsheets do it.`}
          />
        </p>
      )}

      <section aria-labelledby="alloc-h">
        <SectionTitle id="alloc-h" title="Where the money sits" />
        <AllocationBar allocation={p.allocation} />
      </section>

      {p.funds.length > 0 && (
        <section aria-labelledby="funds-h">
          <SectionTitle
            id="funds-h"
            title={`Mutual funds · ${p.funds.length}`}
            aside={rupees(p.fundsValue)}
          />
          <FundsTable funds={p.funds} />
        </section>
      )}

      {p.stocks.length > 0 && (
        <section aria-labelledby="stocks-h">
          <SectionTitle
            id="stocks-h"
            title={`Stocks · ${p.stocks.length}`}
            aside={rupees(p.stocks.reduce((s, x) => s + x.value, 0))}
          />
          <StocksTable stocks={p.stocks} />
          {p.stocksPriceDate && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              Stock prices are from your depository statement dated {shortDate(p.stocksPriceDate)}.
              Daily prices are coming next.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <div className="text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {note && <div className="mt-1 text-xs leading-snug text-[var(--text-secondary)]">{note}</div>}
    </div>
  );
}

function SectionTitle({ id, title, aside }: { id: string; title: string; aside?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {aside && <span className="text-sm tabular-nums text-[var(--text-secondary)]">{aside}</span>}
    </div>
  );
}

const th = "px-3 py-2 text-xs font-medium text-[var(--text-secondary)]";
const td = "px-3 py-3 align-top tabular-nums";

function FundsTable({ funds }: { funds: HoldingView[] }) {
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

function StocksTable({ stocks }: { stocks: HoldingView[] }) {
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

function EmptyState({ slug }: { slug: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-sm">
      <p className="font-medium">No portfolio called &ldquo;{slug}&rdquo; in the database yet.</p>
      <p className="mt-2 text-[var(--text-secondary)]">From services/worker, run:</p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--surface-2)] p-3 font-mono text-xs">
        {slug === "demo" ? "sunday load --demo" : "sunday load --me"}
      </pre>
    </div>
  );
}

function PortfolioSkeleton() {
  return (
    <div className="animate-pulse space-y-10" aria-busy="true" aria-label="Loading portfolio">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-[var(--surface-2)]" />
        ))}
      </div>
      <div className="h-7 rounded bg-[var(--surface-2)]" />
      <div className="h-64 rounded-xl bg-[var(--surface-2)]" />
    </div>
  );
}
