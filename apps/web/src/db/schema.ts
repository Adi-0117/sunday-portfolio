// Source of truth for the database schema. The Python worker writes to these
// tables with plain SQL; migrations are generated from this file by drizzle-kit.
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 20, scale: 2, mode: "number" });
const qty = (name: string) => numeric(name, { precision: 24, scale: 6, mode: "number" });

/** One row per portfolio: "demo" is public and seeded; "me" only ever exists locally. */
export const portfolios = pgTable("portfolios", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  asOf: date("as_of", { mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Anything you can own, keyed by ISIN (the global security ID). */
export const instruments = pgTable("instruments", {
  isin: text("isin").primaryKey(),
  kind: text("kind", { enum: ["fund", "equity"] }).notNull(),
  name: text("name").notNull(),
  amfiCode: text("amfi_code"),
  symbol: text("symbol"),
  exchange: text("exchange"),
  amc: text("amc"),
  /** Fund plan and option, e.g. "Direct Plan · Growth" (from AMFI). */
  plan: text("plan"),
  /** SEBI category from AMFI, e.g. "Equity Scheme - Flexi Cap Fund". */
  category: text("category"),
  /** For stocks: AMFI industry ("Banks"), learned from any fund disclosure that holds it. */
  industry: text("industry"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const holdings = pgTable(
  "holdings",
  {
    id: serial("id").primaryKey(),
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    isin: text("isin")
      .notNull()
      .references(() => instruments.isin),
    heldVia: text("held_via").notNull(),
    units: qty("units").notNull(),
    price: qty("price").notNull(),
    priceDate: date("price_date", { mode: "string" }).notNull(),
    value: money("value").notNull(),
    cost: money("cost"),
  },
  (t) => [uniqueIndex("holdings_portfolio_isin").on(t.portfolioId, t.isin)],
);

export const transactions = pgTable(
  "transactions",
  {
    id: serial("id").primaryKey(),
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    isin: text("isin")
      .notNull()
      .references(() => instruments.isin),
    date: date("date", { mode: "string" }).notNull(),
    kind: text("kind").notNull(),
    amount: money("amount"),
    units: qty("units"),
    price: qty("price"),
  },
  (t) => [index("transactions_portfolio_isin_date").on(t.portfolioId, t.isin, t.date)],
);

/** Daily fund NAVs from AMFI. Shared by every portfolio. */
export const navHistory = pgTable(
  "nav_history",
  {
    isin: text("isin").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    nav: qty("nav").notNull(),
  },
  (t) => [primaryKey({ columns: [t.isin, t.date] })],
);

/** Audit trail of imports: which statements fed a portfolio, and what they warned about. */
export const imports = pgTable("imports", {
  id: serial("id").primaryKey(),
  portfolioId: integer("portfolio_id")
    .notNull()
    .references(() => portfolios.id, { onDelete: "cascade" }),
  sources: text("sources")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  asOf: date("as_of", { mode: "string" }).notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A fund's published monthly portfolio (SEBI disclosure), matched to an instrument we hold.
 * All plans of a scheme share one portfolio, so each held plan ISIN gets its own copy.
 */
export const fundDisclosures = pgTable(
  "fund_disclosures",
  {
    fundIsin: text("fund_isin")
      .notNull()
      .references(() => instruments.isin, { onDelete: "cascade" }),
    asOf: date("as_of", { mode: "string" }).notNull(),
    schemeTitle: text("scheme_title").notNull(),
    source: text("source").notNull(), // e.g. "nippon:auto", "manual:NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls"
    /** Sum of % of NAV over rows with an ISIN. ~0.95-1.0 for equity funds; the rest is cash. */
    coveredPct: numeric("covered_pct", { precision: 8, scale: 6, mode: "number" }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.fundIsin, t.asOf] })],
);

/** One row per security inside a fund's disclosed portfolio. */
export const fundConstituents = pgTable(
  "fund_constituents",
  {
    fundIsin: text("fund_isin").notNull(),
    asOf: date("as_of", { mode: "string" }).notNull(),
    isin: text("isin").notNull(),
    name: text("name").notNull(),
    /** AMFI industry for equity ("Banks"); credit rating for debt ("CRISIL A1+"). */
    industry: text("industry"),
    assetType: text("asset_type", { enum: ["equity", "debt", "other"] }).notNull(),
    pctNav: numeric("pct_nav", { precision: 10, scale: 8, mode: "number" }).notNull(),
    marketValueLakh: numeric("market_value_lakh", { precision: 20, scale: 4, mode: "number" }),
  },
  (t) => [
    primaryKey({ columns: [t.fundIsin, t.asOf, t.isin] }),
    index("fund_constituents_isin").on(t.isin),
  ],
);
