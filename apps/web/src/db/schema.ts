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
