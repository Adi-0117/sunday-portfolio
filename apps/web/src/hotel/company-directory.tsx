"use client";

import Link from "next/link";
import { useDeferredValue, useId, useState } from "react";

import { displayName, rupees, share } from "@/lib/format";
import type { CompanyExposure } from "@/lib/lookthrough";

const SHOW = 25;

/** Every company behind the portfolio, largest first: one search over all of them, no table to scroll sideways. */
export function CompanyDirectory({ companies, total }: { companies: CompanyExposure[]; total: number }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const needle = useDeferredValue(q).trim().toLowerCase();
  const hits = needle
    ? companies.filter((c) => c.name.toLowerCase().includes(needle) || c.industry?.toLowerCase().includes(needle))
    : companies;
  const shown = needle || all ? hits : hits.slice(0, SHOW);

  return (
    <div>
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
      </div>
      <ol className="directory-list">
        {shown.map((c) => (
          <li key={c.isin} className="directory-row">
            <div className="directory-name">
              <Link href={`/company/${c.isin}`}>{displayName(c.name)}</Link>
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
