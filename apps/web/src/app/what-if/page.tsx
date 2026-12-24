import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { viewerSlug } from "@/lib/auth";
import { Glossed } from "@/components/glossary";
import { LineChart } from "@/components/line-chart";
import { pct, returnLabel, rupees, shortDate, signedRupees } from "@/lib/format";
import { FD_RATE, getWhatIf, type WhatIfView } from "@/lib/whatif-data";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "What if · Sunday" };

// Colour follows the scenario, in the validated categorical order. "Money put in" is a
// neutral dashed reference line, not a series hue.
const COLOR = { you: "var(--series-1)", benchmark: "var(--series-2)", fd: "var(--series-3)" } as const;

export default function WhatIfPage() {
  return (
    <main data-page="what-if" className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8">
      <PageHeader
        title="What if"
        lede="Your real SIPs, same dates and amounts, replayed into other choices. What already happened, not predictions."
      />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <WhatIfContent />
      </Suspense>
    </main>
  );
}

async function WhatIfContent() {
  await connection();
  const slug = await viewerSlug();
  const w = await getWhatIf(slug);
  if (!w) {
    return (
      <p className="text-sm text-[var(--text-secondary)]">
        Needs fund transactions and price history. From services/worker run{" "}
        <code className="font-mono text-xs">sunday nav-history</code>.
      </p>
    );
  }
  return (
    <div className="worksheet space-y-12">
      {HOTEL && <Assumptions w={w} />}
      {w.equity && <EquitySection eq={w.equity} asOf={w.asOf} skipped={w.skippedFunds} />}
      {w.parked.length > 0 && <ParkedSection parked={w.parked} />}
      {w.directCosts.length > 0 && (
        <section aria-labelledby="direct-h">
          <h2 id="direct-h" className="mb-1">
            What the &ldquo;Regular&rdquo; plan has cost you
          </h2>
          <p className="mb-4 max-w-3xl text-sm text-[var(--text-secondary)]">
            Every fund comes in two versions holding exactly the same things. The{" "}
            <strong className="text-[var(--text-primary)]">Regular</strong> plan pays a commission to whoever
            sold it to you, taken out of the fund every day. The{" "}
            <strong className="text-[var(--text-primary)]">Direct</strong> plan doesn&apos;t. Groww and Coin only
            sell Direct plans.
          </p>
          <div className="space-y-3">
            {w.directCosts.map((d) => (
              <div key={d.name} className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 text-sm">
                <div className="font-medium">
                  {d.name} <span className="font-normal text-[var(--text-secondary)]">· {d.plan}</span>
                </div>
                <p className="mt-2">
                  The Direct version would be worth{" "}
                  <strong className="tabular-nums">{rupees(d.directValue)}</strong> instead of{" "}
                  <span className="tabular-nums">{rupees(d.regularValue)}</span>: you&apos;ve paid{" "}
                  <strong className="tabular-nums">{rupees(d.directValue - d.regularValue)}</strong> in
                  commission so far, about <strong>{pct(d.annualDrag, 2).replace("+", "")} a year</strong>.
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Small per year, but it&apos;s charged on the whole amount, every year you stay invested.
                  Switching plans counts as selling and buying, which can have tax effects, so check before you
                  move anything.
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {w.equity && <Instalments list={w.equity.instalments} />}
    </div>
  );
}

/** What the comparisons rest on, stated before any result. */
function Assumptions({ w }: { w: WhatIfView }) {
  const eq = w.equity;
  const bench = eq?.scenarios.find((s) => s.key === "benchmark");
  const rows: [string, string][] = [
    ...(eq
      ? ([
          ["Money put in", `${rupees(eq.invested)}, on the same dates and in the same amounts as your SIPs`],
          ["Period", `${shortDate(eq.firstDate)} to ${shortDate(w.asOf)}`],
        ] as [string, string][])
      : []),
    ...(bench ? ([["Index fund", bench.label]] as [string, string][]) : []),
    ["Fixed deposit", `${(FD_RATE * 100).toFixed(0)}% a year`],
    ["Left out", ["stocks", ...w.skippedFunds].join(", ")],
  ];
  return (
    <section aria-labelledby="assume-h" className="worksheet-assumptions">
      <h2 id="assume-h" className="mb-3">
        Assumptions
      </h2>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type Equity = NonNullable<WhatIfView["equity"]>;

function EquitySection({ eq, asOf, skipped }: { eq: Equity; asOf: string; skipped: string[] }) {
  const you = eq.scenarios.find((s) => s.key === "you")!;
  const bench = eq.scenarios.find((s) => s.key === "benchmark")!;
  const fd = eq.scenarios.find((s) => s.key === "fd")!;
  return (
    <>
      <section aria-labelledby="eq-h">
        <h2 id="eq-h" className="mb-1">
          Your equity SIPs vs the simple alternatives
        </h2>
        <p className="mb-4 text-sm text-[var(--text-secondary)]">
          {rupees(eq.invested)} put in since {shortDate(eq.firstDate)}, valued on {shortDate(asOf)}.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {eq.scenarios.map((s) => {
            const r = returnLabel(s.ret);
            return (
              <div key={s.key} data-actual={s.key === "you"} className="worksheet-result rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4">
                {HOTEL && <p className="worksheet-tag">{s.key === "you" ? "What happened" : "Hypothetical"}</p>}
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                  <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: COLOR[s.key] }} />
                  {s.label}
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{rupees(s.value)}</div>
                <div className="mt-1 text-xs text-[var(--text-secondary)]">
                  {signedRupees(s.value - eq.invested)} · {r.text}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Verdict eq={eq} asOf={asOf} you={you.value} bench={bench.value} fd={fd.value} benchLabel={bench.label} />

      <section aria-labelledby="path-h">
        <h2 id="path-h" className="mb-3">
          How each choice grew, week by week
        </h2>
        <LineChart
          ariaLabel={`Value over time from ${shortDate(eq.firstDate)} to ${shortDate(asOf)}: your equity funds, ${bench.label}, fixed deposit, and money put in`}
          dates={eq.path.map((p) => p.date)}
          series={[
            { key: "you", label: "Your funds", color: COLOR.you, values: eq.path.map((p) => p.you) },
            { key: "benchmark", label: "Nifty 50 fund", color: COLOR.benchmark, values: eq.path.map((p) => p.benchmark) },
            { key: "fd", label: `FD at ${(FD_RATE * 100).toFixed(0)}%`, color: COLOR.fd, values: eq.path.map((p) => p.fd) },
            {
              key: "invested",
              label: "Money put in",
              color: "var(--text-secondary)",
              dashed: true,
              values: eq.path.map((p) => p.invested),
            },
          ]}
        />
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          Funds valued at their Growth-option prices (total return), so totals can differ slightly from the
          Portfolio page. Stocks aren&apos;t included: there&apos;s no purchase history for them yet.
          {skipped.length > 0 && ` Left out (no price history): ${skipped.join(", ")}.`}
        </p>
      </section>
    </>
  );
}

function ParkedSection({ parked }: { parked: WhatIfView["parked"] }) {
  return (
    <section aria-labelledby="parked-h">
      <h2 id="parked-h" className="mb-1">
        Money you&apos;ve parked
      </h2>
      <p className="mb-4 max-w-3xl text-sm text-[var(--text-secondary)]">
        <Glossed text="A liquid fund or debt fund is a place to keep cash, not a bet on the stock market, so the fair comparison is a fixed deposit, not an index fund." />
      </p>
      <div className="space-y-3">
        {parked.map((p) => (
          <div key={p.name} className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 text-sm">
            <div className="font-medium">{p.name}</div>
            <p className="mt-2">
              {rupees(p.invested)} in this fund is now <strong className="tabular-nums">{rupees(p.value)}</strong> (
              {returnLabel(p.ret).text}). The same money in a {(FD_RATE * 100).toFixed(0)}% FD would be{" "}
              <span className="tabular-nums">{rupees(p.fdValue)}</span> ({returnLabel(p.fdRet).text}).
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Unlike an FD, a liquid fund has no lock-in and no penalty for taking money out early, and it&apos;s
              taxed only when you withdraw.
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Verdict({
  eq,
  asOf,
  you,
  bench,
  fd,
  benchLabel,
}: {
  eq: Equity;
  asOf: string;
  you: number;
  bench: number;
  fd: number;
  benchLabel: string;
}) {
  const vsBench = you - bench;
  const vsFd = you - fd;
  const months = Math.max(
    1,
    Math.round((Date.parse(asOf) - Date.parse(eq.firstDate)) / (30.44 * 86_400_000)),
  );
  return (
    <section className="max-w-3xl space-y-2 text-sm">
      <p>
        Over {months} month{months === 1 ? "" : "s"}, your equity funds are{" "}
        <strong>
          {rupees(Math.abs(vsBench))} {vsBench >= 0 ? "ahead of" : "behind"}
        </strong>{" "}
        putting the same money into a {benchLabel.replace(/^Demo /, "")}, and{" "}
        <strong>
          {rupees(Math.abs(vsFd))} {vsFd >= 0 ? "ahead of" : "behind"}
        </strong>{" "}
        a fixed deposit.
      </p>
      <p className="text-[var(--text-secondary)]">
        <Glossed
          text={
            months < 12
              ? "That's a short window. Small cap and mid cap funds swing more, so a few months can make any choice look good or bad. Compare against the benchmark over years, not weeks."
              : "Over longer periods, differences like this compound. An index fund is the yardstick: a fund is worth its expense ratio only if it beats this benchmark over many years."
          }
        />
      </p>
    </section>
  );
}

function Instalments({ list: all }: { list: Equity["instalments"] }) {
  const list = all.filter((i) => i.amount >= 100);
  if (list.length < 4) return null;
  const best = list.slice(0, 3);
  const worst = list.slice(-3).reverse();
  const row = (i: Equity["instalments"][number]) => (
    <li key={`${i.fund}-${i.date}`} className="flex items-baseline justify-between gap-4 py-1.5">
      <span>
        {shortDate(i.date)} <span className="text-[var(--text-secondary)]">· {i.fund}</span>
      </span>
      <span className="tabular-nums">{pct(i.gain)}</span>
    </li>
  );
  return (
    <section aria-labelledby="inst-h">
      <h2 id="inst-h" className="mb-1">
        Your best and worst instalments
      </h2>
      <p className="mb-4 max-w-3xl text-sm text-[var(--text-secondary)]">
        <Glossed text="Each SIP buys units at that day's NAV. Instalments made in a dip buy more units and end up your best ones. That's rupee cost averaging: a SIP automatically buys more when prices are low." />
      </p>
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-medium">Best so far</h3>
          <ul className="divide-y divide-[var(--border)] text-sm">{best.map(row)}</ul>
        </div>
        <div>
          <h3 className="mb-1 text-sm font-medium">Worst so far</h3>
          <ul className="divide-y divide-[var(--border)] text-sm">{worst.map(row)}</ul>
        </div>
      </div>
    </section>
  );
}
