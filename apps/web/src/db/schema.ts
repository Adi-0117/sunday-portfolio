// Source of truth for the database schema. The Python worker writes to these
// tables with plain SQL; migrations are generated from this file by drizzle-kit.
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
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
  vector,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 20, scale: 2, mode: "number" });
const qty = (name: string) => numeric(name, { precision: 24, scale: 6, mode: "number" });

/** One row per portfolio: "demo" is seeded; "me" is Adi's; each invited person gets their own. */
export const portfolios = pgTable("portfolios", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  asOf: date("as_of", { mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Who may sign in. Invite-only: an admin adds the email, and the person's own portfolio is
 * made at their first sign-in. AUTH_ALLOWED_EMAIL is the first admin (Adi, portfolio "me").
 * Only the Google email is kept: no name, photo or Google ID.
 */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(), // lowercased
  portfolioId: integer("portfolio_id")
    .unique()
    .references(() => portfolios.id, { onDelete: "set null" }), // null until the first sign-in, and after deletion
  isAdmin: boolean("is_admin").notNull().default(false),
  invitedBy: integer("invited_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }), // set = can't sign in
  /** When they agreed to what Sunday stores (the consent screen at first sign-in). */
  consentedAt: timestamp("consented_at", { withTimezone: true }),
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
  /** Same scheme and plan, Growth option: a total-return price series even for IDCW plans. */
  growthIsin: text("growth_isin"),
  /** Same scheme, Direct plan, Growth option: what the fund costs without distributor commission. */
  directGrowthIsin: text("direct_growth_isin"),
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

/** Funds used as yardsticks in what-ifs (e.g. a Nifty 50 index fund). Demo and real differ. */
export const benchmarks = pgTable(
  "benchmarks",
  {
    scope: text("scope", { enum: ["demo", "real"] }).notNull(),
    key: text("key").notNull(), // "nifty50"
    isin: text("isin").notNull(),
    label: text("label").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
);

/** Plain-English background on a company (Wikipedia for now; filings and LLM later). */
export const companyProfiles = pgTable("company_profiles", {
  isin: text("isin").primaryKey(),
  status: text("status", { enum: ["found", "not_found"] }).notNull(),
  source: text("source").notNull(), // "wikipedia"
  title: text("title"),
  description: text("description"), // short line, e.g. "Indian multinational bank"
  extract: text("extract"), // first paragraph(s)
  url: text("url"),
  /** Longer plain-text article body: the only source an AI explainer may draw from. */
  body: text("body"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One row per LLM call: what ran, how long it took, what it cost, and what came back.
 * Langfuse-style tracing without another account; every LLM feature writes here.
 */
export const llmTraces = pgTable(
  "llm_traces",
  {
    id: serial("id").primaryKey(),
    feature: text("feature").notNull(), // "company_explainer", "eval_judge", ...
    provider: text("provider").notNull(), // "gemini", "ollama"
    model: text("model").notNull(), // requested, e.g. "gemini-flash-lite-latest"
    modelVersion: text("model_version"), // what actually answered
    subject: text("subject"), // e.g. the company ISIN
    prompt: text("prompt").notNull(),
    output: text("output"),
    status: text("status", { enum: ["ok", "error"] }).notNull(),
    error: text("error"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    thinkingTokens: integer("thinking_tokens"),
    latencyMs: integer("latency_ms").notNull(),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }).notNull().default(0),
    evalRun: text("eval_run"), // set when the call was part of an eval
    /** Whose question this was (Ask, story questions); null for shared work like Today. */
    portfolioId: integer("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("llm_traces_feature_created").on(t.feature, t.createdAt),
    index("llm_traces_portfolio_created").on(t.portfolioId, t.createdAt),
  ],
);

/** AI-written plain-English explainer for a company, grounded in companyProfiles.body. */
export const companyExplainers = pgTable("company_explainers", {
  isin: text("isin").primaryKey(),
  model: text("model").notNull(),
  content: jsonb("content").notNull(),
  /** Share of quoted evidence found verbatim in the source (0..1); checked on write. */
  groundedRate: numeric("grounded_rate", { precision: 5, scale: 4, mode: "number" }),
  sourceUrl: text("source_url"),
  traceId: integer("trace_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One news story from a publisher RSS feed. Per the news rule we keep only the headline,
 * link and the feed's own short snippet; never the article body.
 */
export const newsItems = pgTable(
  "news_items",
  {
    id: serial("id").primaryKey(),
    source: text("source").notNull(), // "et_markets", "livemint_companies", ...
    url: text("url").notNull().unique(),
    title: text("title").notNull(),
    snippet: text("snippet"), // the feed's description, trimmed
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    /** Same story from several sources shares a cluster (the earliest item's id). */
    clusterId: integer("cluster_id"),
    /** Brokerage tips ("Buy X; target Rs Y"): opinions, not news. Hidden by default. */
    isTip: boolean("is_tip").notNull().default(false),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("news_items_published").on(t.publishedAt), index("news_items_cluster").on(t.clusterId)],
);

/** Which companies a story mentions, and how we know. */
export const newsMentions = pgTable(
  "news_mentions",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    isin: text("isin").notNull(),
    matched: text("matched").notNull(), // the alias that matched, e.g. "HDFC Bank"
    method: text("method", { enum: ["alias", "llm"] }).notNull().default("alias"),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.isin] }), index("news_mentions_isin").on(t.isin)],
);

/** AI story card for one news story cluster: written from the public headline + snippet only. */
export const newsCards = pgTable("news_cards", {
  clusterId: integer("cluster_id").primaryKey(),
  itemId: integer("item_id").notNull(),
  model: text("model").notNull(),
  content: jsonb("content").notNull(), // { what_happened, why_it_matters, watch, terms[] }
  /** Every number in what_happened appears in the headline/snippet (checked in code). */
  numbersGrounded: boolean("numbers_grounded").notNull(),
  traceId: integer("trace_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Jargon learning: which glossary terms Adi has learned, with spaced-repetition reviews. */
export const learnedTerms = pgTable(
  "learned_terms",
  {
    portfolioSlug: text("portfolio_slug").notNull(),
    term: text("term").notNull(), // glossary slug, e.g. "nav"
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    learnedAt: timestamp("learned_at", { withTimezone: true }),
    reviewCount: integer("review_count").notNull().default(0),
    nextReviewAt: timestamp("next_review_at", { withTimezone: true }),
    lastResult: text("last_result", { enum: ["knew", "fuzzy"] }),
  },
  (t) => [primaryKey({ columns: [t.portfolioSlug, t.term] })],
);

// ---------------------------------------------------------------- Phase 3: RAG

/** Postgres full-text search vector (for the keyword half of hybrid search). */
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/** Embedding size of the local model (BAAI/bge-small-en-v1.5 via fastembed). */
export const EMBEDDING_DIMS = 384;

/** A source document for "Ask anything": public text only (articles, reports, transcripts, news). */
export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", { enum: ["wikipedia", "news", "annual_report", "transcript", "filing", "other"] }).notNull(),
    companyIsin: text("company_isin"),
    title: text("title").notNull(),
    sourceUrl: text("source_url"),
    publishedAt: date("published_at", { mode: "string" }),
    /** Reporting period for transcripts and reports, e.g. "Q2 FY27" or "FY26". */
    period: text("period"),
    /** sha256 of the body: re-ingesting the same text is a no-op. */
    contentHash: text("content_hash").notNull().unique(),
    body: text("body").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_company").on(t.companyIsin), index("documents_kind").on(t.kind)],
);

/** A searchable passage. Each document is chunked once per strategy, so strategies can be compared. */
export const chunks = pgTable(
  "chunks",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    strategy: text("strategy", { enum: ["fixed", "structure"] }).notNull(),
    ord: integer("ord").notNull(),
    heading: text("heading"),
    text: text("text").notNull(),
    tokens: integer("tokens").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMS }),
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('english', coalesce(heading, '') || ' ' || text)`),
  },
  (t) => [
    index("chunks_doc_strategy").on(t.documentId, t.strategy),
    index("chunks_embedding").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv").using("gin", t.tsv),
  ],
);

/**
 * Management tone on one earnings call, per topic. Each stance carries a verbatim quote
 * (checked against the transcript) and passed the claim checker before it is stored.
 */
export const transcriptTones = pgTable("transcript_tones", {
  documentId: integer("document_id")
    .primaryKey()
    .references(() => documents.id, { onDelete: "cascade" }),
  companyIsin: text("company_isin"),
  period: text("period"),
  model: text("model").notNull(),
  /** [{ topic, stance, summary, quote }]: only topics that passed both checks. */
  topics: jsonb("topics").notNull(),
  /** Topics the model labelled but that failed the quote or claim check (kept for evals). */
  dropped: integer("dropped").notNull().default(0),
  /** Caution words ("headwinds", "challenging", ...) per 1,000 words: counted locally, no AI. */
  cautionPer1k: numeric("caution_per_1k", { precision: 6, scale: 2, mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per day the user did something in the daily habit loop (brief, quiz). Streaks come from this. */
export const dailyActivity = pgTable(
  "daily_activity",
  {
    portfolioSlug: text("portfolio_slug").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    briefDone: boolean("brief_done").notNull().default(false),
    quizDone: boolean("quiz_done").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.portfolioSlug, t.day] })],
);

/**
 * Weekly quiz questions about the news, written by AI from public story text. Stored only if
 * the claim checker agreed the right answer is in the story and every wrong option is not.
 */
export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: serial("id").primaryKey(),
    week: date("week", { mode: "string" }).notNull(), // Monday of the quiz week
    itemId: integer("item_id").notNull(), // the news item the question is about
    question: text("question").notNull(),
    options: jsonb("options").notNull(), // string[4], already shuffled
    answerIndex: integer("answer_index").notNull(),
    explanation: text("explanation").notNull(),
    model: text("model").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("quiz_questions_week_item").on(t.week, t.itemId), index("quiz_questions_week").on(t.week)],
);

/** Quiz answers. questionKey: "news:<id>" or "term:<glossary slug>"; one answer per question per week. */
export const quizAnswers = pgTable(
  "quiz_answers",
  {
    portfolioSlug: text("portfolio_slug").notNull(),
    week: date("week", { mode: "string" }).notNull(),
    questionKey: text("question_key").notNull(),
    correct: boolean("correct").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.portfolioSlug, t.week, t.questionKey] })],
);

/**
 * Story mode: "the story so far" for a company with several stories in the news window.
 * Written by AI from the public headlines + summaries only, in date order; each sentence
 * passed the claim check against those texts. Rewritten when the set of stories changes.
 */
export const storyThreads = pgTable("story_threads", {
  isin: text("isin").primaryKey(),
  itemIds: integer("item_ids").array().notNull(), // the stories it was written from, oldest first
  content: jsonb("content").notNull(), // { so_far: string[], open_question: string | null }
  dropped: integer("dropped").notNull().default(0), // sentences the checker removed
  model: text("model").notNull(),
  traceId: integer("trace_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The private, PII-free summary of each imported statement (CAS, tradebook, Zerodha
 * snapshot): what `sunday load --slug <portfolio>` merges. Kept here rather than only as files on the
 * laptop so the cloud worker can re-merge after a Zerodha refresh. No PAN, folio or demat
 * numbers: importers strip those before this point.
 */
export const portfolioImports = pgTable(
  "portfolio_imports",
  {
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // "cams", "cdsl", "zerodha_tradebook", "kite", ...
    asOf: date("as_of", { mode: "string" }).notNull(),
    data: jsonb("data").notNull(), // the normalized Portfolio model
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.portfolioId, t.source, t.asOf] })],
);

/** Every trade and fund order seen at a Zerodha refresh (keys are salted hashes, no IDs). */
export const kiteTradeLog = pgTable(
  "kite_trade_log",
  {
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    entry: jsonb("entry").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.portfolioId, t.key] })],
);

/**
 * "Connect Gmail": Sunday reads only statement emails (CDSL, NSDL, CAMS, KFintech) from the
 * person's mailbox each day. The Google refresh token and the PAN (the statements'
 * password) are stored sealed with SUNDAY_DATA_KEY (AES-256-GCM), never in plain text,
 * and are deleted on disconnect. Adi's decision, 2026-12-11.
 */
export const gmailConnections = pgTable("gmail_connections", {
  portfolioId: integer("portfolio_id")
    .primaryKey()
    .references(() => portfolios.id, { onDelete: "cascade" }),
  email: text("email").notNull(), // the connected mailbox, shown so they know which one
  refreshTokenSealed: text("refresh_token_sealed").notNull(),
  panSealed: text("pan_sealed").notNull(),
  status: text("status").notNull().default("ok"), // ok | revoked | error
  note: text("note"), // our own words about the last check; never email content
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  newestStatement: date("newest_statement", { mode: "string" }),
});

/** Which emails a person's sync has already handled (Gmail message ids only). */
export const gmailSeen = pgTable(
  "gmail_seen",
  {
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    outcome: text("outcome").notNull(), // imported | not-a-statement | unreadable | wrong-sender
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.portfolioId, t.messageId] })],
);

// ---------------------------------------------------------------- Today: the daily dose

/** World and India headlines from general feeds (headline + link + feed snippet only). */
export const worldItems = pgTable(
  "world_items",
  {
    id: serial("id").primaryKey(),
    source: text("source").notNull(), // "bbc_world", "thehindu_india", ...
    url: text("url").notNull().unique(),
    title: text("title").notNull(),
    snippet: text("snippet"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    /** Set once the editor pass has looked at it; storyId if it became part of a big story. */
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    storyId: integer("story_id"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("world_items_published").on(t.publishedAt), index("world_items_story").on(t.storyId)],
);

export type WorldStoryContent = {
  headline: string;
  one_line: string;
  what_happened: string[];
  key_numbers: { value: string; label: string }[];
  why_india: string;
  why_world: string;
  background: string;
  watch: string;
  terms: { term: string; meaning: string }[];
};
export type WorldPlace = { name: string; lat: number; lon: number };
export type WorldPhoto = { src: string; author: string; licence: string; link: string; width?: number; height?: number };
export type WorldLink = { title: string; url: string; description: string };

/** One big story, explained. Rewritten only when new reporting arrives. */
export const worldStories = pgTable(
  "world_stories",
  {
    id: serial("id").primaryKey(),
    /** The editor's working title (used to match later headlines to this story). */
    title: text("title").notNull(),
    category: text("category").notNull(), // India, World, Economy, Science & tech, Climate, Health, Sport
    region: text("region").notNull().default(""),
    importance: integer("importance").notNull(), // 1-10
    content: jsonb("content").$type<WorldStoryContent>(),
    places: jsonb("places").$type<WorldPlace[]>().notNull().default([]),
    photo: jsonb("photo").$type<WorldPhoto | null>(),
    links: jsonb("links").$type<WorldLink[]>().notNull().default([]), // Wikipedia pages used as background
    /** Wikipedia "In the news" blurbs about this event (a source for the writer, never shown). */
    itn: jsonb("itn").$type<string[]>().notNull().default([]),
    /** The editor's pointers, kept for later rewrites: Wikipedia pages and place names. */
    hints: jsonb("hints").$type<{ wiki: string[]; places: string[] }>().notNull().default({ wiki: [], places: [] }),
    /** Shown only when every check passed (claims supported, numbers in the sources, no banned phrasing). */
    shown: boolean("shown").notNull().default(false),
    model: text("model"),
    traceId: integer("trace_id"),
    itemCount: integer("item_count").notNull().default(0), // reports behind the current write-up
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    writtenAt: timestamp("written_at", { withTimezone: true }),
  },
  (t) => [index("world_stories_first_seen").on(t.firstSeenAt)],
);

/** Daily refresh runs (prices, news, cards, stories, quiz): when, and which steps failed. */
export const refreshRuns = pgTable("refresh_runs", {
  id: serial("id").primaryKey(),
  trigger: text("trigger").notNull(), // "schedule", "open", "manual"
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  failed: jsonb("failed").notNull().default([]), // step names that failed
});

/** One row per AI question a person asks (Ask, story questions): the daily cap counts these. */
export const aiQuestions = pgTable(
  "ai_questions",
  {
    id: serial("id").primaryKey(),
    portfolioId: integer("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // "ask" | "story"
    askedAt: timestamp("asked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_questions_portfolio_asked").on(t.portfolioId, t.askedAt)],
);
