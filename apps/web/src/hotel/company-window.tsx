"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { Hotspots } from "./hotspots";

export type CompanyRef = { isin: string; name: string; industry: string };

const BUILDINGS = 8;
const RESULTS = 8;

/**
 * Companies as a few buildings out of the window, plus a search over all of them. `companies` is
 * largest holding first; the buildings are then ordered by industry so neighbours belong together.
 */
export function CompanyWindow({ companies }: { companies: CompanyRef[] }) {
  const id = useId();
  const [q, setQ] = useState("");
  const shown = companies
    .slice(0, BUILDINGS)
    .sort((a, b) => a.industry.localeCompare(b.industry) || a.isin.localeCompare(b.isin));
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? companies.filter((c) => c.name.toLowerCase().includes(needle) || c.industry.toLowerCase().includes(needle))
    : [];
  return (
    <section className="hotel-search panel" aria-labelledby={`${id}-h`}>
      <Hotspots
        view="window"
        label="Companies in the skyline"
        spots={shown.map((c, i) => ({ anchor: `b${i + 1}`, label: c.name, detail: c.industry, href: `/company/${c.isin}` }))}
      />
      <h2 id={`${id}-h`}>Find a company</h2>
      <p className="label mt-1">
        Pick a lit building, or search all {companies.length}. The skyline is imagined: a building says nothing about a
        company&apos;s size or where it is.
      </p>
      <label htmlFor={id} className="sr-only">
        Company or industry
      </label>
      <input
        id={id}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Company or industry"
        autoComplete="off"
        className="mt-3 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"
      />
      <p role="status" className="label mt-2">
        {needle && (hits.length ? `${hits.length} found${hits.length > RESULTS ? `, first ${RESULTS} shown` : ""}` : "No match")}
      </p>
      {hits.length > 0 && (
        <ul className="mt-1 divide-y divide-[var(--border)]">
          {hits.slice(0, RESULTS).map((c) => (
            <li key={c.isin}>
              <Link href={`/company/${c.isin}`} className="flex justify-between gap-4 py-2.5 hover:text-[var(--accent)]">
                <span>{c.name}</span>
                <span className="label text-right">{c.industry}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
