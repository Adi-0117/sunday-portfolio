# Sunday Portfolio: build plan

**One line:** an app that teaches me finance through my own money. Everything starts from what I hold and explains itself as I read it.

**Constraints:** 5–8 hrs/week (weekends), so each milestone (W1, W2, …) is about one weekend. Phase 1 must be useful by the end of W4.

## Decisions (settled 2026-12-07)

| Topic | Decision |
|---|---|
| Holdings | MF SIPs via **Groww** and **Zerodha Coin**; direct stocks via **Zerodha Kite** |
| Frontend / API | Next.js (App Router, TS) on Vercel |
| DB | Postgres (Neon) + **pgvector**, Drizzle ORM |
| Worker | Python 3.12: `casparser` for CAS PDFs, ingestion jobs, RAG pipeline, evals. Docker on Fly.io or Railway |
| LLMs | Claude API with Adi's own key (`claude-opus-5-5`) for app features; Gemini free tier as the eval judge (another model family). One provider interface (`llm.py`) with tracing + cost. Local model tried and dropped (2026-12-09) |
| Tracing | Langfuse (self-hosted or cloud free tier) from the first LLM call |
| Privacy | Real statements live in `private/` (gitignored, pre-commit hook). Public repo ships a synthetic demo portfolio |

## Data sources (and what each one is for)

| What | Source | Notes |
|---|---|---|
| Groww MF holdings + full txn history | CAMS/KFintech **detailed** CAS PDF (camsonline.com → CAS, "Detailed", with transactions) | Covers every non-demat folio across AMCs |
| Kite stocks + Coin MF holdings | **CDSL CAS** (monthly email from CDSL, or cdslindia.com) | Holdings only, no history. Coin funds ALSO appear in the CAMS CAS, marked "(Demat)" (verified 2026-12-08), so dedupe by ISIN |
| Coin + Kite transaction history | Zerodha **Console → Reports → Tradebook** CSV (equity and MF segments) | Needed for XIRR on Coin SIPs and stocks |
| Daily NAVs | AMFI `NAVAll.txt` (official, free) and mfapi.in for history | |
| Fund holdings ("what's inside") | AMC monthly portfolio disclosures (SEBI-mandated, per-AMC Excel files) | The messiest part. Write one adapter per AMC I actually hold, not all ~45 |
| Stock prices | NSE bhavcopy (daily EOD file) | EOD is enough. No live ticks |
| Filings / announcements | NSE and BSE corporate announcements, annual reports, earnings call transcripts (filed with exchanges) | Phase 2–3 corpus |
| News | Publisher RSS feeds, company IR pages | Store headline + link + summary only. No full-text scraping |

> Verified 2026-12-08: the CAMS CAS lists demat-held (Coin) funds too, with cost. The DETAILED CAS includes transactions for demat funds too (verified). Also, the CAMS CAS only covers folios registered to the email used in the request.

---

## Roadmap order (Adi, 2026-12-09)
1. **Complete the system:** Phases 3 and 4 below, on the laptop setup.
2. **Use it on my own devices:** cloud deploy for one user. Vercel (web) + Neon (Postgres) + GitHub Actions (scheduled jobs), refresh-on-open for stale data, a login restricted to Adi, real holdings in the private cloud DB. Free tiers (the worker's host needs a card on file).
3. **Other people last:** multi-user accounts, CAS upload from the browser, per-user data and costs, privacy (DPDP Act) work.

**Step 2 status (2026-12-09): done.** Live at https://sunday-portfolio-alpha.vercel.app (see `docs/DEPLOY.md`). Decisions: worker on Google Cloud Run (Hugging Face Docker Spaces turned out to need PRO; Adi chose Cloud Run's free tier with a card on file), sign in with Google (Adi's one email only; switched from GitHub on 2026-12-09). Found while planning: the worker can't be a Vercel function (150 MB of local models), and Action logs will be public once the repo is (it's the public showcase), so the daily job is a signed ping to the worker, never the refresh itself.
- [x] Worker as a service (`sunday serve`: /ask, /kite-sync, /refresh; shared secret, docs pages off; 9 tests)
- [x] One refresh routine for laptop and cloud (`sunday refresh`, `service.py`); runs are recorded in `refresh_runs` and never overlap
- [x] Statement summaries and the Zerodha trade log moved into the DB (`portfolio_imports`, `kite_trade_log`; `sunday upload-private`); the reloaded portfolio matched before/after exactly
- [x] Login: proxy + session check at every data read and Server Function; HMAC cookie; fails closed when half-configured (6 tests)
- [x] Web calls the worker over HTTP when `WORKER_URL` is set; refresh-on-open when data is 20 h old; "Updated 5 h ago" line
- [x] Deploy files: Cloud Run Dockerfile + `scripts/deploy-worker.ps1`, daily-refresh Action, `scripts/copy-db-to-cloud.ps1`
- [x] Worker live on Cloud Run (asia-southeast1; `scripts/deploy-worker.ps1` uploads committed files only; health, token check, Ask and the Neon connection verified)
- [x] Web live on Vercel (`scripts/deploy-web.ps1`); login gate checked live (redirects, 401, forged cookie refused); cloud Kite app keys on both sides
- [x] Adi signed in with Google from the phone; portfolio, Ask, refresh-on-open and Zerodha all work (2026-12-09)
- [x] Accounts + first deploy (Adi: Neon, Google Cloud project with billing, `gcloud auth login`, `vercel login`, Google OAuth client, cloud Kite app)

**Polish pass (Adi, 2026-12-10): step back, new look, then page by page.** Dark "Sunday dusk" theme with cinematic backdrops, Manrope type, square sticky top bar, Portfolio as a dashboard. Then each page, functionality as well as looks:
- [x] Today is now "the big picture": the biggest India and world stories, not tied to holdings (Adi: "my daily dose… updates when something important happens"). `sunday world-news`: general feeds (The Hindu, Indian Express, Mint, BBC, Guardian, Al Jazeera, NPR) + Wikipedia's "In the news"; a Haiku editor groups and rates; kept only if big (8+, or 7+ for Indian news or Wikipedia's picks) and confirmed by 2+ outlets or Wikipedia. Explainer from headlines + Wikipedia summaries; every sentence and key number checked twice (both checks must pass), numbers must be in the sources. Globe map per story (Natural Earth, server-drawn, India outlined for scale, km from Delhi), freely licensed Commons photo with credit (places first; a person only if the headline is about them). Story page: key numbers, what happened, where, why it matters (India / world), backstory, worth watching, words to know, reported by. Portfolio news stays on News
- [x] Eval `sunday eval-world` (made-up events, so anything extra is invented): shown faithfulness 98–100%, traps kept out 100%, modality 100%, editor picks 100%, ~$0.006 a run. Real runs ~$0.01–0.03 each
- Today refreshes with the daily job, once a day (Adi, 2026-12-10: "once a day is fine")
- [x] New type and structure everywhere (Adi, 2026-12-10: labels, headings and layout, not theme or colours): page header with eyebrow, short title and lede; section heads with quiet actions; labels, icon meta rows, change chips. Rules in `docs/DESIGN.md`
- [x] Ask about a story, from Today stories and company stories (`sunday ask-story`, `/ask-story`). Facts: the story's reports, Wikipedia background, related documents and (for "my…" questions) the portfolio, cited and claim-checked; short "the sources don't say…" sentences skip the check. Below them, an optional **"Thinking it through"** part: Sunday's own reasoning from general knowledge, clearly marked (Adi's decision, 2026-12-10: facts + marked reasoning). It must hedge, add no new specifics, and make no price calls or advice; a Haiku review drops sentences that break this, code drops any with numbers the facts lack. Eval `sunday eval-story-ask` (made-up stories): shown faithfulness 100%, reasoning rules kept 100%, refusals 100%, ~$0.009 a run; ~$0.002 and ~20–30 s a question. Live progress: the steps stream to the page (`/api/ask-story` → worker `/ask-story/stream`, NDJSON): sources found, writing, checking (held up / removed), thinking, reviewing; checked facts show before the reasoning is done
- [x] Statement upload on Portfolio (Adi, 2026-12-11): any CAS PDF (CDSL/NSDL stocks from any broker, CAMS/KFintech funds from any app) + password, read in memory only (CLAUDE.md exception), PII stripped, then the portfolio reloads; errors never echo the password or PDF (tested). SIP estimates were built and then dropped the same day (Adi: SIPs can be anywhere, not just Groww; keep it general)
- [ ] Next pages: Adi's ideas, one at a time

Parked until step 2/3: free end-of-day stock prices (option b: try BSE bhavcopy etc. once, honestly) and the 8 AM laptop scheduler (superseded by cloud jobs in step 2).

## Step 3: Sunday for other people (started 2026-12-11)
Decisions (Adi, 2026-12-11): **invite-only** first (Adi adds emails; Google sign-in); **Adi pays for AI with a per-user daily cap** (about 20 AI questions a day; shared content like Today is written once for everyone); **holdings come from the depository, not the broker**: the CDSL/NSDL CAS lists every stock across every broker, the CAMS/KFintech CAS every fund across every app. Prices update daily for everyone; share counts change when the person uploads a statement (later: CDSL OTP fetch via a partner such as CASParser, no PDF), or taps Refresh for Zerodha. Daily share counts without the person's consent each time need an Account Aggregator licence: not for us. No SIP guessing (dropped 2026-12-11).

- [x] **3a Accounts:** `users` (Google email only, invited by, last seen, removed), invites at `/people` (admins only); `AUTH_ALLOWED_EMAIL` is the first admin and gets "me"; anyone else gets their own `p-<random>` portfolio at first sign-in, with a "what to upload" welcome on Portfolio. The proxy checks only the cookie's signature; `currentSlug()` checks the invite in the DB. Kite stays "me"-only (personal Kite app). No public demo for signed-out visitors (Adi, 2026-12-11: not needed)
- [x] **3b Per-user data:** `portfolio_imports` and `kite_trade_log` keyed by portfolio (migration 0021 moves existing rows to "me"); the worker takes the slug per request (Ask, story questions, statement upload, Zerodha); story cards, threads and the weekly quiz rank by every real portfolio's holdings (one shared quiz; answers already per person). Test: two portfolios never see each other's statements
- [x] **3c-1 Connect Gmail (2026-12-11):** after sign-in, "Connect Gmail" (read-only, asked separately from login) + PAN, both stored sealed. Daily refresh step `gmail-sync` reads new CDSL/NSDL/CAMS/KFintech statement emails (DKIM-checked) and rebuilds that portfolio; first connect looks back 120 days so no upload is needed. A depository statement also lists funds. Upload popups (CDSL instant download, NSDL IDeAS, CAMS detailed) stay as the alternative. Next: contract-note readers (Zerodha, Groww, Upstox, Angel One) for same-day trades; forwarding fallback for non-Gmail (needs a domain); Google verification: not for now (Adi, 2026-12-11: stay unverified, under Google's 100-user cap for Gmail access; verifying needs a yearly paid security assessment, roughly $540-900)
- [x] **3c Getting holdings in:** first-run screen on Portfolio: Connect Gmail first (with a note to use the mailbox the statements arrive at), then the Stocks / Mutual funds cards as upload popups. Zerodha connect stays "me"-only: Kite Connect Personal serves only its owner's account. Contract notes (2026-12-11): Zerodha's "Combined Equity Contract Note" is read from connected Gmail (`reportsmailer.zerodha.net`, DKIM-checked) or uploaded in the Stocks popup (`contract_note.py`): per-trade rows from Annexure A, refused unless they add up to the note's own summary; trades go into the trade log (hashed trade numbers, `source: contract_note`), counted once alongside Kite; trades after a statement roll it forward even without full history. Groww's monthly "Transaction and Holding Statement" (its own demat statement; Groww sends no contract notes for fund-only users) is read from Gmail (subject-filtered) or upload (`dp_statement.py`, checked against its own totals and closing balances); a newer statement's fund units now win over an older CAMS copy (return dropped until a fresh CAMS). Groww stock contract notes, Upstox, Angel One need a real sample each. Still open: a forwarding address for non-Gmail users (skipped for now, Adi 2026-12-11: needs a domain), Google verification: not for now (Adi, 2026-12-11: stay unverified, under Google's 100-user cap for Gmail access; verifying needs a yearly paid security assessment, roughly $540-900), and later the CDSL OTP fetch partner
- [x] **3d AI costs (2026-12-11):** `llm_traces.portfolio_id` set for every call inside a person's question (the checker's too, via a context variable in `llm.py`); `ai_questions` counts Ask + story questions; `quota.py` caps non-admins at `AI_DAILY_QUESTIONS` (default 20) a day, India time, with a clear message and no AI spend once reached; "N of 20 left today" on Ask; per-person questions and 30-day cost plus shared cost on `/people`. Tests in `test_quota.py`
- [x] **3e Privacy (DPDP Act, 2026-12-11):** consent screen at first sign-in (`/welcome`, `users.consented_at`; `currentSlug()` sends you there until you agree); "Your data" page (`/account`): download everything as JSON and delete account + data (revokes Gmail at Google); admin Remove also deletes the data. Both find personal tables by `portfolio_id`/`portfolio_slug` columns, so new tables are covered. People's questions are forgotten after 90 days (`sunday prune`, daily). Logs checked: the worker client reads only status codes, refresh logs print random slugs and PII-free notes. Privacy page updated.

## Phase 1: "What do I actually own?" (W1–W4)

**W1: Import pipeline (worker)** ← *scaffolded*
- [x] Repo, privacy guardrails (`.gitignore`, `.githooks/pre-commit`)
- [x] Normalized portfolio model with no PII (`services/worker/src/sunday_worker/models.py`)
- [x] CAS → normalized JSON for CAMS/KFin/CDSL/NSDL (`cas_import.py`)
- [x] XIRR + per-fund and portfolio summary CLI, tests
- [x] Synthetic demo portfolio + seed
- [x] Run it on real CDSL + CAMS (summary) statements: both import cleanly
- [x] Re-imported the CAMS **detailed** CAS: it includes SIP history for demat (Coin) funds too, so the tradebook is only needed for stock history
- [x] Returns under 1 year are shown as absolute, not annualised (XIRR exaggerates short periods)
- [x] Merge sources by ISIN (done in W2)
- [x] Zerodha tradebook importer (`sunday import-tradebook`, CSV/XLSX, PII stripped, no-PII test). Merge checks the trades against the statement on its date, then rolls holdings forward with newer trades (sold, topped up, newly bought). Loaded 2026-12-09: all 5 stocks have history

**W2: Database + first screen** ← *done 2026-12-08*
- [x] Local Postgres 17 + pgvector in Docker (`docker-compose.yml`, port 5442)
- [x] Drizzle schema + migration: `portfolios`, `instruments`, `holdings`, `transactions`, `nav_history`, `imports` (`apps/web/src/db/schema.ts`)
- [x] Merge statements by ISIN (`merge.py`): prefer the copy with history, then the newest
- [x] `sunday load --me | --demo` writes to Postgres; cleans CDSL stock names
- [x] AMFI NAV refresh (`sunday refresh-navs`): clean fund names, plan, SEBI category, daily NAV history
- [x] `/portfolio` screen: totals, return (plain gain under 1 yr, XIRR after), allocation bar, funds + stocks tables, demo mode, dark mode
- [x] Daily stock prices: BSE's public end-of-day file serves honest scripts (`sunday stock-prices`, in the daily refresh; `--days N` backfills). NSE blocks scripts
- [x] Zerodha refresh without downloads (2026-12-09): Kite Connect Personal (free), "Refresh from Zerodha" button, one login per day (Zerodha asks that the login is not automated), no token stored; trades logged without IDs; merge rolls stocks and Coin funds forward only when the trades/orders explain the change
- [ ] Deploy: Neon + Vercel with the demo portfolio

**W3: Look-through ("what's inside my funds")** ← *in progress 2026-12-08*
- [x] Generic parser for SEBI monthly portfolio disclosures (`disclosures.py`): header-driven, handles both % scales, "$0.00%" cells, duplicate ISINs, debt/cash sections; weights must sum to ~100%
- [x] Fetched automatically with an honest User-Agent: Nippon, PPFAS, Invesco. Manual (site refuses scripts): HDFC (403), Kotak (CAPTCHA). Drop into `data/disclosures/inbox/`
- [x] Foreign holdings (US ISINs held by flexi cap funds) counted as equity; arbitrage and REITs as other
- [x] `sunday holdings`: parse, match to held funds by scheme name, store `fund_disclosures` + `fund_constituents`; learns stock industries from every scheme parsed
- [x] `/companies`: what the money is in (shares/debt/cash/not yet visible), every company with direct + via-fund routes, industries, fund overlap
- [x] Synthetic demo disclosures, so the public demo shows overlap
- [x] All 5 funds looked through (2026-12-08). Kotak needs the *Consolidated* (monthly) file, not the Fortnightly one, which covers debt funds only
- [x] Parser handles HDFC (labels in the ISIN column) and Kotak ("ISIN Code", "Portfolio of X as on <date>") layouts
- [x] Debt look-through: `/companies` shows who the debt funds lend to (borrowers merged across papers, T-bills as one) and amounts by rating grade
- [x] Daily stock prices (BSE, see W2)
- Rule learned: don't retry or disguise requests to sites that block scripts. Use an honest UA or a manual download

**W4: Company pages + what-ifs** ← *done 2026-12-08 (except the LLM explainer)*
- [x] AMFI NAV history (`sunday nav-history`): downloads all schemes month by month and keeps only what we need, so nobody learns which funds we hold
- [x] Each fund's Growth-option and Direct-plan twins resolved by name (total-return prices even for IDCW plans)
- [x] `/what-if`: equity SIPs replayed into a Nifty 50 index fund and a 7% FD (weekly chart), parked cash vs FD, Regular-vs-Direct commission cost, best/worst instalments. Equity and parked cash are compared separately: comparing a liquid fund with an index was misleading
- [x] `/company/[isin]`: your stake and every route to it, plus Wikipedia background with attribution
- [x] Wikipedia matcher + golden eval (`evals/profile_matching.json`, `sunday eval-profiles`): 25/25 after fixing ITC→"ITC Entertainment", parent-company traps (ABB India ≠ ABB) and renamed articles (HCLTech). Tuned on the same set, so add held-out cases before trusting the number
- [x] LLM explainer on company pages, free: Gemini free tier (`gemini-flash-lite-latest`). Only public text goes to the cloud: enforced by `PublicCompanyContext` + `send_to_cloud_ok`, with tests
- [x] Grounding by construction: every point carries a verbatim quote, checked in code; unquoted points are dropped
- [x] Tracing: every LLM call → `llm_traces` (model version, tokens, latency, errors, cost $0)
- [x] Eval (`sunday eval-explainers`, `evals/explainer_cases.json`, results in `evals/results/`): grounding, must-mention, specific peers, banned phrases (code) + faithfulness judged by Gemma (another model family). Run 3: 5/5 at 100% on every metric, $0. Run 1 caught "competitors" the source never called competitors; run 2 showed category "peers" ("FMCG companies in India"). Both fixed and now measured
- [x] Local model tried (Ollama, qwen3.5:9b on an i7-1250U, no GPU): 10.4 min for one explainer (1,255 output tokens) vs ~3 s on Gemini; 1 of 5 eval cases in over an hour. Dropped: too slow, memory-heavy, laptop-only (no phone). Switched to the Claude API
- **Phase 1 exit test:** open it on a Sunday and learn something about your own money. ✓ (Regular-plan cost, 357 companies, index-fund gap)

## Phase 2: News tied to holdings + jargon layer (W5–W9)

**W5: News feed v1** ← *done 2026-12-09*
- [x] Sources tested once each with an honest UA: ET (2 feeds), Mint (2), Moneycontrol, BusinessLine ✓; Business Standard and BSE refused (403) → not used. General feeds only, tagged locally, so no site learns what we hold
- [x] `sunday news`: store headline + link + feed snippet only; group same story across sources (title Jaccard, ±2 days); re-tag the last 30 days every run
- [x] Company tagging by alias (full names, "&"/"and", L&T/SBI/HUL-style acronyms, never generic single words, venue names like "BSE" only as "BSE Ltd")
- [x] Tips, brokerage calls and technical screens flagged and hidden (opinions/chart patterns, not news)
- [x] Eval `evals/news_tagging.json` (in CI): 29 tagging cases P=1.0 R=1.0, 16 tip cases 100%. Real headlines found the BSE-venue, curly-apostrophe and "N largecap stocks" gaps the first eval missed. Tuned on these cases, so keep adding real misses
- [x] `/news`: one card per story, ranked by log(₹ exposure) × 36 h half-life, market wraps ×0.3; chips link to company pages
- [x] AI story cards (`sunday story-cards`): what happened / why it matters / worth watching + terms, from headline + snippet only (`PublicStoryContext`); "₹X of yours" added in code. Every number in "what happened" must appear in the source (code check); failing cards are held back
- [x] Eval `evals/story_cards.json` (`sunday eval-stories`): 6/6, numbers grounded 100%, faithfulness 100% (Gemma judge), 0 banned, $0
- [x] Modality: "said to sell" had become "reportedly sold". Fixed in the writer prompt and the checker rubric; 3 modality cases added to the story eval (9/9 kept modality)
- [x] Checker eval (`sunday eval-checker`, `evals/checker_cases.json`): the claim checker itself catches 5/5 unsupported claims (reversed comparison, plan as done, wrong number, unstated inference, future as past) and passes 5/5 supported ones
- [x] Trivial AI-suggested terms ("executive") filtered; ones in the glossary become tappable
- [x] Switched to Claude (2026-12-09): `claude-haiku-5-5` (cheapest; Adi: "don't use high costing models") as writer and as checker/judge (Gemma dropped: overload errors stalled evals). Real cost per call in `llm_traces.cost_usd`; whole day of runs + evals ≈ $0.04
- [x] Check step before anything is shown (`verify.py`): each claim re-read against the source, unsupported ones dropped. Caught "HDFC Bank larger than SBI by assets" (reversed; quote check had passed). Evals: raw 92% → shown 100% faithful for explainers and story cards
- [x] Holdings may go to Claude (Adi's decision 2026-12-09) via `contains_personal_data=True`; Gemini refuses such prompts in code
- [x] Jargon layer (see below)
- [x] Daily refresh script `scripts/daily-refresh.ps1` (prices, news, story cards; holdings on Mondays; log in private/logs). Registering it with Task Scheduler is Adi's step: `scripts/install-schedule.ps1`
- Ingest NSE/BSE announcements and RSS feeds. Dedupe (MinHash or embedding similarity). Tag companies (ISIN/name NER + LLM verification)
- Rank by **₹ exposure** (direct + look-through) × event importance
- Every story card: *what happened / why it matters to me / what to watch next*
- Jargon layer: term dictionary plus inline detection. A tap explains the term using your own holding as the example. Track learned terms (spaced repetition)

**W6: Jargon layer** ← *done 2026-12-09*
- [x] Glossary of 51 beginner terms (`lib/glossary.ts`) across funds, returns, costs, markets, company news, debt and accounts
- [x] Inline detection (`<Glossed>`): first occurrence per text, longest alias first, acronyms matched exactly ("gossip" ≠ SIP); 6 matcher tests
- [x] Tap a term: plain definition + "In your portfolio" example built in code from real numbers (no AI, so nothing invented): e.g. "You've made 4 SIP payments into <your fund>, ₹3,000 at a time"; 5 example tests
- [x] Learned terms + spaced repetition (`learned_terms`, reviews after 1/3/7/16/35/90 days) on `/learn`, via Server Actions that validate every input; demo portfolio keeps progress in the browser
- [x] Used on News cards, company explainers, What-if and Portfolio notes
- Deferred on purpose: LLM verification of company tags. Alias tagging is at P=R=1.0 on 29 cases and real-headline misses were fixed in code; revisit only if false tags show up

**Phase 2 exit test:** open News on a weekday, understand every story about your money, and tap any word you don't know. ✓

## Phase 3: Ask anything (RAG + evals + tracing). Most important for jobs
Design (2026-12-09):
- **Workflow, not an agent:** code retrieves (document chunks + the user's portfolio facts), then one Claude Haiku call answers with the API's native citations. Cheaper, predictable, easy to evaluate
- **Embeddings local and free** (`fastembed`, small open model on CPU) in **pgvector**; **hybrid search** (Postgres FTS + vectors, reciprocal rank fusion) then **reranking** (local cross-encoder vs Claude Haiku, measured)
- **Corpus:** (1) Wikipedia bodies + news already stored; (2) annual reports and earnings-call transcripts from company investor-relations pages (honest one-try fetch; refusals become a manual drop in `data/corpus/inbox/`)
- **Evals from day one:** golden questions with known source passages: recall@k and MRR per chunking strategy (fixed-size vs structure-aware); answers: faithfulness via the claim checker, citation accuracy; cost and latency per question from `llm_traces`

**W10: retrieval foundation**
- [x] pgvector + `documents` / `chunks` tables, two chunking strategies
- [x] Local embeddings, FTS, hybrid retrieval with RRF
- [x] Ingest the corpus we already have (Wikipedia bodies, news)
- [x] Golden retrieval set + `sunday eval-retrieval` (recall@k, MRR per strategy). Fixed 180-word chunks + hybrid: hit@1 81%, MRR 0.881; heading-based chunks were too small (59%)

**W11: answers**
- [x] `/ask` page: question → retrieve → Claude answer with citations → claim check
- [x] Portfolio-aware questions ("why did my fund drop this week?") from real NAV and holdings data (Claude only, per the data rule)
- [x] Answer eval: faithfulness, citation accuracy, refusal when the corpus doesn't know (10/10, raw faithfulness 81%, ~$0.001/question)

**W12: real documents**
- [x] Annual reports and earnings-call transcripts (PDF → text → chunks): `sunday ingest-docs` from `data/corpus/inbox/` (NSE/BSE block scripts, so downloads are manual). Pending: Adi downloads transcripts for top holdings
- [x] Reranking comparison (local MiniLM cross-encoder: hit@1 81→91%, +1.7 s on CPU; off for Ask, which reads the top 6 anyway); `sunday cost-report`. Haiku as reranker not tried: local already near the ceiling
- [x] Earnings-call tone tracking quarter over quarter (`sunday tone`, company page; eval 93% exact / 100% within one step). Running on KFintech and Mastek (3 calls each, from their own IR sites). Kaynes and HDFC Bank transcripts are on NSE/BSE only: manual download

## Phase 4: Fun news + voice (W17+)
- [x] 5-card daily brief (`/today`): top 5 stories by money touched, checked cards first, then a word of the day (preferring unlearned words). No new AI cost
- [x] Streaks (`daily_activity`): finishing the brief or the quiz counts for the day (India dates); a streak breaks only after a whole missed day. Demo portfolio keeps it in the browser
- [x] Weekly quiz (`/quiz`): 5 glossary questions built in code (learned words first, wrong options from the same topic) + 5 news questions from `sunday quiz` (Haiku, headline + snippet only, kept only if the checker supports the right answer and the explanation and rejects all 3 wrong ones). News questions shown only for stories touching the viewed portfolio. Eval `sunday eval-quiz`: 6/6 kept, 100%/100%, 0 banned, $0.0025; real week: 5/5 kept, ~$0.002
- [x] Story mode (`/story/[isin]`, `sunday story-threads`): for companies you own with 2+ stories in 14 days (market wraps excluded), Haiku writes "the story so far" in date order from headlines + snippets only, plus one open question. Each sentence is checked against all the stories; numbers must appear in them; advice and remarks about the reporting itself are dropped. Events are never linked as cause and effect unless a story says so. Entry points: "Running stories" on /news, "Follow the story" on cards and in /today, a link on the company page. Rewritten only when a company's set of stories changes
- [x] Eval `sunday eval-threads` (5 synthetic runs with traps: unlinked events, a plan that must stay a plan, a passing mention to leave out, a stated cause that may be kept): raw faithfulness 91–100%, shown 100% on an independent re-check, 0 invented causal links, off-topic story left out 100%, 0 banned, ~$0.002 a run. Found and fixed: zero-padded dates ("05 December") made the number check drop true sentences
- [x] "How one event spreads" graph: story → companies it names → your shares and funds, band thickness in rupees (`lib/spread.ts`, tested; tails fold into "Other"). On every news card ("How this reaches your money") and on story pages, with hover tooltips and a table view. Code only, no AI
- Voice (skipped for now, Adi 2026-12-09):
  - 3-minute voice briefing: script → streaming TTS. Then real-time voice Q&A (WebSocket, STT → LLM → TTS, latency budget < 1s to first audio, Hindi + English)

## Hotel redesign ("The Night Before")
- [x] First pass behind a build flag, off by default: `NEXT_PUBLIC_SUNDAY_SHELL=hotel`. Shell in `apps/web/src/hotel/` (routes to views, hotspots, `/home`), artwork and theme in `src/hotel/visual/` and `public/hotel/` (WebPs from the supplied reference PNGs)
- [x] Lamp-off state: Blender-made lamp, wood and window glow removed (`src/hotel/visual/studio`)
- [x] Depth at the window (step 1): on desktop with a mouse, `/home` leans on three registered planes (`src/hotel/depth.ts`, layers in `public/hotel/depth/`, made by `visual/studio/depth.mjs`); everything else keeps the still original. Check the keycard hotspot once while signed in
- [x] The harbour (step 2A): water ripples and the ferry crosses while Home is idle, on desktop only. WebGL over the far plane (`src/hotel/harbour*.ts`), art in `public/hotel/harbour/` from `visual/studio/harbour.mjs`; any failure leaves the painting
- [x] The city (step 2B): train, road traffic, aircraft and the neighbouring suites on the far plane (`visual/city-motion.mjs`); tablets get these over the flat painting. All layers share one clock, loop and Pause motion button (`src/hotel/motion.ts`). Optional room sound in "Just the view"
- [x] Home composition (HOME-01): no bars on `/home`, only the wordmark and a labelled Menu (`HomeBar` in `components/site-nav.tsx`); the big figure and top story are gone. A Portfolio control on the desk, or the leather folder beside the lamp, opens the summary (`hotel/portfolio-note.tsx`, native popover). Looks in `visual/home.css`, folder art from `visual/studio/folder.py`
- [x] Arriving (ARRIVAL-01): on the first page load of `/home` the curtains open on the harbour and "Welcome to Sunday." shows once (about 4 s; half a second on later visits; never on refresh, back or from another page). `hotel/arrival.ts` decides before first paint and holds all state in `data-arrival` on `<html>`; `hotel/curtain.tsx` runs it, `visual/curtain.mjs` draws it. Skip, Escape, reduced or paused motion, slow or missing art all end in plain Home
- [x] The rest of the hotel (FINISH-01): one bar on every page but Home (`RoomBar` in `components/site-nav.tsx`: mark, Home, Menu with the current page marked). The folder or the Portfolio button opens one summary, and "Open full Portfolio" unfolds it into `/portfolio` (`hotel/sheet-link.tsx`; a plain link when motion is reduced or paused). Today and News as a dated paper, Companies as a searchable directory, Ask as the concierge, What if as a worksheet, Learn and Quiz as a notebook. Looks in `visual/finish.css`; no maths, data or worker changes
- [x] Streaks: hidden on Today and Quiz in the hotel look only. Scores and progress stay, days are still recorded, the classic look still shows them
- [x] Rolled out 2026-12-23: flag on in Vercel production, deployed from `52f6dc5`
- [x] The evening pass (EVENING-01, on `hotel/evening-01`, not released):
  - One sheet of paper from folder to statement and back (`hotel/sheet.ts`, over ordinary navigation). The view transition is gone: it froze the room for about 0.4 s. The note stays readable until the page arrives. The total shows its Funds and Stocks parts, each with its price date
  - Companies: the page moves aside and the seven largest companies have a tower in the window (`hotel/skyline.ts`, `skyline-view.tsx`), named and lit from the directory and back. From 1280px, 14:9 or wider, with a mouse; the directory always lists everyone. The city is made up and the page says so
  - The room opposite: a guest crosses, turns off the lamp and leaves (`hotel/suite.ts`, `visual/suite-canvas.tsx`), once every 223 s on the shared clock
  - The lamp is remembered between visits and set before first paint (`hotel/lamp.ts`)
  - Paper: story globes print in ink (`--globe-*`), a quiet day has its own layout, Ask separates your question from the examples, no developer commands in hotel copy
- [ ] Bug, older than the hotel and in both looks: someone invited who has not agreed yet cannot read `/privacy`, the page Welcome links to. The glossary in the root layout calls `getLearned()` on every page (`components/glossary.tsx`), which goes through `viewerSlug()` and redirects to `/welcome`. Reproduced on synthetic data. Left alone in EVENING-01 because it touches the sign-in flow

## On "future insights" (kept open, done honestly)
Not doing: price targets or "will it go up". Doing: scenario ranges (historical return distributions shown as bands, labelled as such), what-ifs on my own cash flows, SIP projection under several return assumptions, management-tone drift, and a "what to watch" list. Revisit later: a backtested, clearly-caveated experiment page, which also makes good eval material.

## Portfolio deliverables (for job applications)
- Public repo with README, architecture diagram, eval numbers table
- Live demo on the synthetic portfolio
- 2-minute demo video at the end of Phase 3
