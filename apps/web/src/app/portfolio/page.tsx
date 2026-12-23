import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { currentSlug } from "@/lib/auth";
import { Glossed } from "@/components/glossary";
import {
  pct,
  quantity,
  returnLabel,
  rupees,
  rupees2,
  share,
  displayName,
  shortDate,
  signedRupees,
} from "@/lib/format";
import { getPortfolioHistory, type Spark } from "@/lib/history-data";
import { getPortfolio, type HoldingView } from "@/lib/portfolio";
import { HoldingTabs } from "@/components/holding-tiles";
import { Sparkline } from "@/components/sparkline";
import { ValueChart } from "@/components/value-chart";
import { ChangeChip, PageHeader, SectionHeader } from "@/components/ui";

import { AllocationBar } from "./allocation-bar";
import { TopoBackdrop } from "./topo-backdrop";
import { lastUpdated } from "./last-updated";
import { UpdatePanel } from "./update-panel";
import { StatementBar } from "./statement-bar";
import { StatementCards } from "./statement-upload";
import { ConnectGmail } from "./gmail-controls";
import { GMAIL_OUTCOMES, GmailPanel } from "./gmail-panel";
import { gmailAvailable, gmailStatus } from "@/lib/gmail";
import { ZerodhaBar } from "./zerodha-bar";

export const metadata: Metadata = { title: "Portfolio · Sunday" };

export default function PortfolioPage({ searchParams }: PageProps<"/portfolio">) {
  return (
    <main className="tight-top solid-cards w-full px-4 py-10 sm:px-8 lg:px-12">
      {!HOTEL && <TopoBackdrop />}
      <PageHeader title="Portfolio" />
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
  if (!p.isDemo && p.funds.length + p.stocks.length === 0) return <Welcome slug={slug} gmail={one(q.gmail)} />;

  const gain = p.fundsValue - p.fundsInvested;
  const ret = returnLabel(p.fundsReturn);

  const history = await getPortfolioHistory(p);
  const gainPath = history.funds.slice(-120).map((x) => x.value - x.invested);
  const stocksValue = p.stocks.reduce((s, x) => s + x.value, 0);

  const updated = p.isDemo ? null : await lastUpdated(slug);
  const today = new Date().toISOString().slice(0, 10);
  const updatedLabel = updated === today ? "today" : updated ? shortDate(updated) : "";
  const staleDays = updated ? Math.round((new Date(today).getTime() - new Date(updated).getTime()) / 86_400_000) : null;

  return (
    <div className="space-y-8">
      {!p.isDemo && (
        <UpdatePanel
          summary={
            updated ? (
              <>
                Holdings as of <strong className="text-[var(--text-primary)]">{updatedLabel}</strong>
              </>
            ) : (
              "No data source has reported in yet"
            )
          }
          stale={staleDays === null || staleDays > 35}
          autoOpen={Boolean(one(q.kite) || one(q.gmail))}
        >
          {slug === "me" && <ZerodhaBar slug={slug} outcome={one(q.kite)} msg={one(q.msg)} />}
          <StatementBar slug={slug} />
          <GmailPanel slug={slug} outcome={one(q.gmail)} />
        </UpdatePanel>
      )}
      {p.isDemo && (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          You&apos;re looking at a <strong className="text-[var(--text-primary)]">demo portfolio</strong>.
          Every fund, stock and number here is synthetic.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* The wallet: total, headline numbers and the value-over-time chart. */}
        <section aria-label="Total value" className="panel-hero lg:col-span-8">
          <p className="label">Total value</p>
          <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-2">
            <div className="font-display text-[clamp(2.75rem,7vw,4.5rem)] leading-none tabular-nums">{rupees(p.totalValue)}</div>
            {p.fundsInvested > 0 && (
              <span className="mb-2">
                <ChangeChip value={gain}>{pct(gain / p.fundsInvested)} on funds</ChangeChip>
              </span>
            )}
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-4 border-y border-[var(--border)] py-4 text-sm">
            <Mini label="Put into funds" value={rupees(p.fundsInvested)} />
            <Mini label="Fund gain" value={signedRupees(gain)} />
            <Mini label={p.fundsReturn?.annualised ? "Yearly return" : "Return so far"} value={ret.text} hint={ret.hint} />
          </dl>
          {history.funds.length > 2 ? (
            <div className="mt-5">
              <h2 className="mb-3">Your funds over time</h2>
              <ValueChart points={history.funds} />
            </div>
          ) : (
            <p className="mt-5 text-sm text-[var(--text-secondary)]">The chart appears once there is some price history.</p>
          )}
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span>{p.fundsPriceDate ? `Funds priced ${shortDate(p.fundsPriceDate)}` : null}</span>
            <span>Stock prices only go back a few weeks, so the chart shows funds.</span>
          </div>
          <div className="mt-6 border-t border-[var(--border)] pt-5">
            <h2 id="alloc-h" className="mb-3">Where the money sits</h2>
            <AllocationBar allocation={p.allocation} />
          </div>
        </section>

        {/* The side column: gain card, where the money sits, and the holdings as tiles. */}
        <div className="space-y-4 lg:col-span-4">
          <section aria-label="Fund gain" className="panel flex items-center justify-between gap-4">
            <div>
              <p className="label">Fund gain</p>
              <div className="mt-2 font-display text-4xl leading-none tabular-nums">{signedRupees(gain)}</div>
              {p.fundsInvested > 0 && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-[0.82rem] text-[var(--text-secondary)]">
                  <ChangeChip value={gain}>{pct(gain / p.fundsInvested)}</ChangeChip>
                  on {rupees(p.fundsInvested)} put in
                </p>
              )}
            </div>
            <Sparkline points={gainPath} className="h-14 w-32 shrink-0" color="var(--accent)" label="Fund gain over the last months" />
          </section>

          <section aria-labelledby="holdings-h" className="panel">
            <SectionHeader id="holdings-h" title="Holdings" action={{ href: "#all-holdings", label: "See all" }} />
            <HoldingTabs
              tabs={[
                { key: "funds", label: "Funds", count: p.funds.length, content: <Tiles items={p.funds} sparks={history.sparks} /> },
                { key: "stocks", label: "Stocks", count: p.stocks.length, content: <Tiles items={p.stocks} sparks={history.sparks} /> },
              ]}
            />
          </section>
        </div>
      </div>

      {p.firstInvested && !p.fundsReturn?.annualised && (
        <p className="text-sm text-[var(--text-secondary)]">
          <Glossed
            text={`Your first investment was on ${shortDate(p.firstInvested)}. Under a year, a yearly rate would exaggerate (+6% in 5 months reads as "15% a year"), so returns show as an absolute return until XIRR makes sense, the same way fund factsheets do it.`}
          />
        </p>
      )}

      <details id="all-holdings" className="group panel">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[1.02rem] font-semibold">
          Every holding in detail
          <span className="text-[var(--text-secondary)] transition-transform group-open:rotate-180">⌄</span>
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
                <p className="mt-2 text-xs text-[var(--text-secondary)]">Stock prices as of {shortDate(p.stocksPriceDate)}.</p>
              )}
            </section>
          )}
        </div>
      </details>
    </div>
  );
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div title={hint}>
      <dt className="label">{label}</dt>
      <dd className="mt-1 text-[1.05rem] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

const initials = (name: string) =>
  name
    .replace(/\b(fund|direct|growth|plan|regular|ltd|limited|the)\b/gi, "")
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Holdings as wallet tiles: badge, worth, and how it has moved. */
function Tiles({ items, sparks }: { items: HoldingView[]; sparks: Record<string, Spark> }) {
  return (
    <ul className="grid grid-cols-2 gap-2.5">
      {items.map((h) => {
        const spark = sparks[h.isin];
        const fund = h.kind === "fund";
        const r = returnLabel(h.ret);
        const move = fund ? (h.ret ? { pct: h.ret.value, label: r.text } : null) : spark?.change ? { pct: spark.change.pct, label: `${pct(spark.change.pct)} 30d` } : null;
        const up = (move?.pct ?? 0) >= 0;
        const badge = fund ? h.category?.replace(/^.*? - /, "").replace(/ Fund$/, "") : h.symbol;
        return (
          <li key={h.isin} className="tile">
            <div className="flex items-start justify-between gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.07] text-[0.7rem] font-semibold tracking-wide">
                {initials(displayName(h.name)) || "·"}
              </span>
              {badge && (
                <span className="max-w-[60%] truncate rounded-full border border-[var(--border)] px-2 py-0.5 text-[0.65rem] text-[var(--text-secondary)]">
                  {badge}
                </span>
              )}
            </div>
            <div className="mt-3 line-clamp-2 min-h-[2.5em] text-[0.82rem] leading-tight">{displayName(h.name)}</div>
            <div className="mt-2 flex items-end justify-between gap-2">
              <div>
                <div className="text-sm font-medium tabular-nums">{rupees(h.value)}</div>
                {move && (
                  <div className={`text-[0.7rem] tabular-nums ${up ? "text-[var(--tone-up)]" : "text-[var(--tone-down)]"}`}>{move.label}</div>
                )}
              </div>
              {spark && spark.points.length > 1 ? (
                <Sparkline points={spark.points} className="h-7 w-14" color={up ? "var(--tone-up)" : "var(--tone-down)"} />
              ) : (
                <span className="max-w-[50%] text-right text-[0.65rem] leading-tight text-[var(--text-secondary)]">
                  No daily price yet
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function SectionTitle({ id, title, aside }: { id: string; title: string; aside?: string }) {
  return (
    <div className="section-head">
      <h2 id={id}>{title}</h2>
      {aside && <span className="label tabular-nums">{aside}</span>}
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
    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-1)] p-8 text-sm">
      <p className="font-medium">No portfolio called &ldquo;{slug}&rdquo; in the database yet.</p>
      <p className="mt-2 text-[var(--text-secondary)]">From services/worker, run:</p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--surface-2)] p-3 font-mono text-xs">
        {slug === "demo" ? "sunday load --demo" : `sunday load --slug ${slug}`}
      </pre>
    </div>
  );
}

/** A new person's first visit: nothing in the portfolio yet. Gmail first, uploading as the alternative. */
async function Welcome({ slug, gmail }: { slug: string; gmail?: string }) {
  const canEmail = gmailAvailable();
  const connected = canEmail ? await gmailStatus(slug) : null;
  return (
    <div className="space-y-4">
      <section className="panel-hero space-y-5">
        <div>
          <p className="label">Welcome</p>
          <h2 className="mt-2 font-display text-2xl">Add what you own</h2>
          <p className="mt-2 max-w-2xl text-[var(--text-secondary)]">
            Sunday builds your portfolio from the official statements of everything you hold: stocks from any broker and
            mutual funds from any app.
          </p>
        </div>
        {canEmail && !connected && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-4">
            <div className="min-w-0 max-w-xl">
              <p className="font-medium">Automatic: connect Gmail</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Sunday picks up the statement CDSL or NSDL already emails you each month, now and from then on. No
                uploads, ever. Connect the Gmail your stock statements arrive at.
              </p>
            </div>
            <ConnectGmail />
            {gmail && GMAIL_OUTCOMES[gmail] && <p className="basis-full text-sm text-[var(--tone-down)]">{GMAIL_OUTCOMES[gmail]}</p>}
          </div>
        )}
        <div className="space-y-3">
          {canEmail && !connected && <p className="label">Or upload a statement yourself</p>}
          <StatementCards />
        </div>
        <p className="text-sm text-[var(--text-secondary)]">
          Statements are read once in memory and never stored: Sunday keeps only what you hold, with no PAN, folio or account
          numbers.
        </p>
      </section>
      {connected && <GmailPanel slug={slug} outcome={gmail} />}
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
