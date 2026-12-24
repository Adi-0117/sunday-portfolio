import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { CompanyDirectory } from "@/hotel/company-directory";
import { HOTEL } from "@/hotel/flag";
import { viewerSlug } from "@/lib/auth";
import { Glossed } from "@/components/glossary";
import { SegmentedBar, type Segment } from "@/components/segmented-bar";
import { rupees, share, shortDate } from "@/lib/format";
import { GRADE_LABEL, type Lending as LendingView } from "@/lib/lending";
import type { CompanyExposure } from "@/lib/lookthrough";
import { getLookThrough, type LookThroughView } from "@/lib/lookthrough-data";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Companies · Sunday" };

// Where a person can download each fund house's monthly portfolio (public statutory files).
const AMC_PAGES: [match: string, label: string][] = [
  ["nippon", "fetched automatically"],
  ["ppfas", "amc.ppfas.com/downloads/portfolio-disclosure"],
  ["invesco", "invescomutualfund.com/literature-and-form?tab=Complete"],
  ["kotak", "kotakmf.com: search the site for “monthly portfolio”"],
  ["hdfc", "hdfcfund.com: search the site for “monthly portfolio”"],
];

export default function CompaniesPage() {
  return (
    <main data-page="companies" className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8">
      <PageHeader
        title={HOTEL ? "Companies" : "Inside your funds"}
        lede="A mutual fund is a basket of companies. Each month every fund publishes what's in its basket, so your SIP money can be followed all the way to the companies it ends up in."
      />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <CompaniesContent />
      </Suspense>
    </main>
  );
}

async function CompaniesContent() {
  await connection();
  const slug = await viewerSlug();
  const lt = await getLookThrough(slug);
  if (!lt) {
    return <p className="text-[var(--text-secondary)]">No portfolio loaded. Run `sunday load`.</p>;
  }

  const total = lt.portfolio.totalValue;
  const equity = lt.composition.find((c) => c.key === "equity")?.amount ?? 0;

  const companies = (
    <section aria-labelledby="co-h">
      <SectionTitle
        id="co-h"
        title={`Companies you own · ${lt.companies.length}`}
        aside={`${rupees(equity)} in company shares`}
      />
      {HOTEL && lt.companies.length > 0 ? (
        <CompanyDirectory companies={lt.companies} total={total} />
      ) : (
        <CompaniesTable companies={lt.companies} total={total} />
      )}
    </section>
  );

  return (
    <div className="space-y-12">
      {HOTEL && companies}
      {(!HOTEL || lt.portfolio.funds.length > 0) && <Coverage lt={lt} />}

      <section aria-labelledby="comp-h">
        <SectionTitle id="comp-h" title="What your money is actually in" />
        <SegmentedBar segments={compositionSegments(lt)} />
        <p className="mt-3 max-w-3xl text-sm text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">Company shares</strong> means you own a slice of a
          business. <strong className="text-[var(--text-primary)]">Debt</strong> means the fund has lent
          money (to banks, companies or the government) and earns interest.{" "}
          <strong className="text-[var(--text-primary)]">Cash</strong> is money parked for a day or two so
          the fund can pay people who withdraw.
        </p>
      </section>

      {!HOTEL && companies}

      {lt.sectors.length > 0 && (
        <section aria-labelledby="sec-h">
          <SectionTitle id="sec-h" title="Which industries" />
          <SectorBars sectors={lt.sectors} equity={equity} />
        </section>
      )}

      {lt.lending.total > 0.5 && (
        <section aria-labelledby="debt-h">
          <SectionTitle id="debt-h" title="Who your debt money is lent to" aside={`${rupees(lt.lending.total)} lent`} />
          <Lending lending={lt.lending} />
        </section>
      )}

      <section aria-labelledby="ov-h">
        <SectionTitle id="ov-h" title="Do your funds overlap?" />
        <Overlap lt={lt} />
      </section>
    </div>
  );
}

function compositionSegments(lt: LookThroughView): Segment[] {
  const label = {
    equity: "Company shares",
    debt: "Debt (loans the fund made)",
    cash: "Cash & short-term",
    unknown: "Not looked inside yet",
  } as const;
  const color = {
    equity: "var(--series-1)",
    debt: "var(--series-3)",
    cash: "var(--series-4)",
    unknown: "var(--text-secondary)",
  } as const;
  return lt.composition.map((c) => ({
    key: c.key,
    label: label[c.key],
    value: c.amount,
    color: color[c.key],
    hatched: c.key === "unknown",
  }));
}

function Coverage({ lt }: { lt: LookThroughView }) {
  const fundsTotal = lt.portfolio.fundsValue;
  const covered = lt.coveredFunds.reduce((s, f) => s + f.value, 0);
  const amcOf = new Map(lt.portfolio.funds.map((f) => [f.isin, f.amc ?? ""]));
  const dates = [...new Set(Object.values(lt.disclosureDates))].sort();
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-5">
      <p className="text-sm">
        Looking inside <strong>{lt.coveredFunds.length}</strong> of your {lt.portfolio.funds.length} funds
        ({rupees(covered)} of {rupees(fundsTotal)}, {share(fundsTotal ? covered / fundsTotal : 0)}).
        {dates.length > 0 && (
          <span className="text-[var(--text-secondary)]">
            {" "}
            Fund portfolios as of {dates.map(shortDate).join(", ")}, valued at today&apos;s fund prices.
          </span>
        )}
      </p>
      {lt.missingFunds.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-[var(--text-secondary)]">
            How to see inside the other {lt.missingFunds.length}
          </summary>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5">
            {lt.missingFunds.map((f) => {
              const amc = (amcOf.get(f.isin) ?? "").toLowerCase();
              const where = AMC_PAGES.find(([m]) => amc.includes(m))?.[1] ?? "the fund house's website";
              return (
                <li key={f.isin}>
                  <span className="font-medium">{f.name}</span>
                  <span className="text-[var(--text-secondary)]">: {where}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-[var(--text-secondary)]">
            Save the Excel file into <code className="font-mono text-xs">data/disclosures/inbox/</code>, then
            run <code className="font-mono text-xs">sunday holdings</code>.
          </p>
        </details>
      )}
    </section>
  );
}

const SHOW = 25;

function CompaniesTable({ companies, total }: { companies: CompanyExposure[]; total: number }) {
  if (!companies.length) {
    return <p className="text-sm text-[var(--text-secondary)]">No company holdings visible yet.</p>;
  }
  const rows = (list: CompanyExposure[], offset: number) =>
    list.map((c, i) => (
      <tr key={c.isin}>
        <td className="w-8 px-3 py-3 align-top text-xs tabular-nums text-[var(--text-secondary)]">
          {offset + i + 1}
        </td>
        <td className="px-3 py-3 align-top">
          <Link href={`/company/${c.isin}`} className="font-medium hover:underline">
            {c.name}
          </Link>
          <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{c.industry}</div>
        </td>
        <td className="px-3 py-3 align-top">
          <ul className="space-y-0.5 text-xs text-[var(--text-secondary)]">
            {c.routes.map((r, k) => (
              <li key={k} className="flex justify-between gap-4">
                <span className={r.via === "direct" ? "font-medium text-[var(--text-primary)]" : undefined}>
                  {r.via === "direct" ? "Direct shares" : `via ${r.label}`}
                </span>
                <span className="tabular-nums">{rupees(r.amount)}</span>
              </li>
            ))}
          </ul>
        </td>
        <td className="px-3 py-3 text-right align-top font-medium tabular-nums">{rupees(c.total)}</td>
        <td className="px-3 py-3 text-right align-top text-xs tabular-nums text-[var(--text-secondary)]">
          {share(c.total / total)}
        </td>
      </tr>
    ));
  const head = (
    <thead className="bg-[var(--surface-2)] text-left">
      <tr>
        <th className="px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">#</th>
        <th className="px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">Company</th>
        <th className="px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">How you own it</th>
        <th className="px-3 py-2 text-right text-xs font-medium text-[var(--text-secondary)]">Your money</th>
        <th className="px-3 py-2 text-right text-xs font-medium text-[var(--text-secondary)]">
          Of portfolio
        </th>
      </tr>
    </thead>
  );
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full min-w-[680px] text-sm">
        {head}
        <tbody className="divide-y divide-[var(--border)]">{rows(companies.slice(0, SHOW), 0)}</tbody>
      </table>
      {companies.length > SHOW && (
        <details className="border-t border-[var(--border)]">
          <summary className="cursor-pointer px-3 py-3 text-sm text-[var(--text-secondary)]">
            Show the other {companies.length - SHOW} companies
          </summary>
          <table className="w-full min-w-[680px] text-sm">
            <tbody className="divide-y divide-[var(--border)]">
              {rows(companies.slice(SHOW), SHOW)}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

const TOP_SECTORS = 12;

/** One series (magnitude), so one hue; every bar carries its own label and value. */
function SectorBars({ sectors, equity }: { sectors: LookThroughView["sectors"]; equity: number }) {
  const top = sectors.slice(0, TOP_SECTORS);
  const rest = sectors.slice(TOP_SECTORS).reduce((s, x) => s + x.amount, 0);
  const list = rest > 0 ? [...top, { industry: `${sectors.length - TOP_SECTORS} other industries`, amount: rest }] : top;
  const max = Math.max(...list.map((s) => s.amount));
  return (
    <div>
      <ul className="space-y-2">
        {list.map((s) => (
          <li
            key={s.industry}
            className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-sm"
            title={`${s.industry}: ${rupees(s.amount)} (${share(s.amount / equity)} of your company shares)`}
          >
            <span className="truncate">{s.industry}</span>
            <div className="h-3">
              <div
                className="h-full rounded-r-[4px]"
                style={{ width: `${Math.max((s.amount / max) * 100, 0.5)}%`, background: "var(--series-1)" }}
              />
            </div>
            <span className="w-28 text-right tabular-nums text-[var(--text-secondary)]">
              {rupees(s.amount)} · {share(s.amount / equity)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-[var(--text-secondary)]">
        Share of the money you have in company shares (directly and through funds). Industries are the
        ones fund houses report, using AMFI&apos;s standard list.
      </p>
    </div>
  );
}

const TOP_BORROWERS = 10;

function Lending({ lending }: { lending: LendingView }) {
  const max = Math.max(...lending.grades.map((g) => g.amount));
  const top = lending.borrowers.slice(0, TOP_BORROWERS);
  const rest = lending.borrowers.slice(TOP_BORROWERS);
  const restAmount = rest.reduce((s, b) => s + b.amount, 0);
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-[var(--text-secondary)]">
        <Glossed
          text={`Your ${lending.funds.join(" and ")} ${lending.funds.length > 1 ? "lend" : "lends"} money to these borrowers and earn interest on it. The credit rating is an agency's view of how likely the borrower is to repay: A1+ is the safest short-term grade, and Treasury bills are loans to the Government of India.`}
        />
      </p>
      <div>
        <h3 className="mb-3">By rating</h3>
        <ul className="space-y-2">
          {lending.grades.map((g) => (
            <li key={g.grade} className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-sm">
              <span className="truncate">{GRADE_LABEL[g.grade]}</span>
              <div className="h-3">
                <div
                  className="h-full rounded-r-[4px]"
                  style={{ width: `${Math.max((g.amount / max) * 100, 0.5)}%`, background: "var(--series-1)" }}
                />
              </div>
              <span className="w-28 text-right tabular-nums text-[var(--text-secondary)]">
                {rupees(g.amount)} · {share(g.amount / lending.total)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-3">Biggest borrowers</h3>
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] text-sm">
          {top.map((b) => (
            <li key={b.name} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <span className="min-w-0">
                <span className="font-medium">{b.name}</span>
                <span className="text-[var(--text-secondary)]">
                  {" "}
                  · {GRADE_LABEL[b.grade]}
                  {b.papers > 1 ? ` · ${b.papers} loans` : ""}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{rupees(b.amount)}</span>
            </li>
          ))}
          {rest.length > 0 && (
            <li className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-[var(--text-secondary)]">
              <span>{rest.length} other borrowers</span>
              <span className="tabular-nums">{rupees(restAmount)}</span>
            </li>
          )}
        </ul>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        From each fund&apos;s latest monthly portfolio. Ratings are the ones the fund house reports. Where one
        borrower has loans with different ratings, the lowest is shown.
      </p>
    </div>
  );
}

function Overlap({ lt }: { lt: LookThroughView }) {
  const name = new Map(lt.coveredFunds.map((f) => [f.isin, f.name]));
  if (!lt.overlap.length) {
    return (
      <p className="max-w-3xl text-sm text-[var(--text-secondary)]">
        Overlap shows how much two of your funds hold the same companies. Owning three funds that all
        buy the same 20 stocks is really one fund with three fees. This needs at least two equity funds
        with their portfolios loaded.
      </p>
    );
  }
  return (
    <div>
      <ul className="space-y-2">
        {[...lt.overlap]
          .sort((a, b) => b.pct - a.pct)
          .map((o) => (
            <li
              key={`${o.a}-${o.b}`}
              className="grid grid-cols-[minmax(0,1fr)_8rem_3.5rem] items-center gap-3 text-sm"
            >
              <span className="truncate">
                {name.get(o.a)} <span className="text-[var(--text-secondary)]">&amp;</span> {name.get(o.b)}
              </span>
              <div className="h-2 rounded-full bg-[var(--surface-2)]">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.max(o.pct * 100, 1)}%`, background: "var(--series-1)" }}
                />
              </div>
              <span className="text-right tabular-nums">{share(o.pct)}</span>
            </li>
          ))}
      </ul>
      <p className="mt-3 max-w-3xl text-xs text-[var(--text-secondary)]">
        Overlap = for every company both funds hold, take the smaller of the two weights, then add them up.
        0% means completely different companies; 100% means the same fund twice.
      </p>
    </div>
  );
}

function SectionTitle({ id, title, aside }: { id: string; title: string; aside?: string }) {
  return (
    <div className="section-head">
      <h2 id={id}>{title}</h2>
      {aside && <span className="meta tabular-nums">{aside}</span>}
    </div>
  );
}
