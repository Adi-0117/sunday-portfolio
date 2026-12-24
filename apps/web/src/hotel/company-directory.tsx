"use client";

import Link from "next/link";
import { useDeferredValue, useId, useState } from "react";

import { displayName, rupees, share } from "@/lib/format";
import type { CompanyExposure } from "@/lib/lookthrough";

import { towersFor } from "./skyline";
import { Skyline, useSkyline } from "./skyline-view";

const SHOW = 25;

/**
 * Every company behind the portfolio, largest first: one search over all of them, no table to scroll
 * sideways. The first few also have a tower in the window; pointing at either finds the other.
 */
export function CompanyDirectory({ companies, total }: { companies: CompanyExposure[]; total: number }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [pointed, setPointed] = useState<string | null>(null);
  const beside = useSkyline();
  const needle = useDeferredValue(q).trim().toLowerCase();
  const hits = needle
    ? companies.filter((c) => c.name.toLowerCase().includes(needle) || c.industry?.toLowerCase().includes(needle))
    : companies;
  const shown = needle || all ? hits : hits.slice(0, SHOW);
  const towers = new Set(beside ? towersFor(companies).map((t) => t.company.isin) : []);
  const found = new Set(needle ? hits.map((c) => c.isin) : []);

  return (
    <div>
      <Skyline
        companies={companies.map((c) => ({ isin: c.isin, name: displayName(c.name), industry: c.industry }))}
        named={pointed}
        lit={(isin) => found.has(isin)}
        onPoint={setPointed}
      />
      <div className="directory-search">
        <label htmlFor={id} className="mb-2 block font-semibold">
          Find a company or industry
        </label>
        <input
          id={id}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--well)] px-3 py-2.5"
        />
        <p role="status" className="label mt-2">
          {needle ? (hits.length ? `${hits.length} of ${companies.length} companies` : "No company or industry matches that") : ""}
        </p>
        {towers.size > 0 && (
          <p className="directory-window">
            <Pane />
            <span>
              {towers.size === 1 ? "One company has" : `Your largest ${towers.size} have`} a tower in the window. The city is
              made up: a building says nothing about a company&apos;s size or where it is.
            </span>
          </p>
        )}
      </div>
      <ol className="directory-list">
        {shown.map((c) => (
          <li
            key={c.isin}
            className="directory-row"
            data-pointed={c.isin === pointed || undefined}
            onPointerEnter={() => towers.has(c.isin) && setPointed(c.isin)}
            onPointerLeave={() => setPointed(null)}
            onFocus={() => towers.has(c.isin) && setPointed(c.isin)}
            onBlur={() => setPointed(null)}
          >
            <div className="directory-name">
              <Link href={`/company/${c.isin}`}>{displayName(c.name)}</Link>
              {towers.has(c.isin) && <Pane />}
              {c.industry && <small>{c.industry}</small>}
            </div>
            <ul className="directory-routes">
              {c.routes.map((r, k) => (
                <li key={k}>
                  <span>{r.via === "direct" ? "Direct shares" : `via ${r.label}`}</span>
                  <span className="tabular-nums">{rupees(r.amount)}</span>
                </li>
              ))}
            </ul>
            <div className="directory-worth tabular-nums">
              <span>{rupees(c.total)}</span>
              <small>{share(c.total / total)} of portfolio</small>
            </div>
          </li>
        ))}
      </ol>
      {!needle && hits.length > SHOW && (
        <button type="button" onClick={() => setAll((a) => !a)} aria-expanded={all} className="directory-more">
          {all ? `Show the largest ${SHOW}` : `Show the other ${hits.length - SHOW} companies`}
        </button>
      )}
    </div>
  );
}

/** A lit window: this one can be found outside. */
function Pane() {
  return <span aria-hidden className="directory-pane" />;
}
