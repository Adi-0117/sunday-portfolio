# Sunday Portfolio: notes for Claude

- Roadmap and settled decisions: `docs/PLAN.md`. Tick items off there as they land.
- `apps/web` is Next.js 16. Read `apps/web/AGENTS.md` and the bundled docs in `node_modules/next/dist/docs/` before writing Next code.
- DB: Postgres in Docker on port 5442 (`docker compose up -d`). Schema source of truth is `apps/web/src/db/schema.ts`; change it, then `pnpm db:generate && pnpm db:migrate`. The worker writes with plain SQL (`db.py`).
- One `.env` at the repo root, shared by the web app, drizzle-kit and the worker.
- Return maths exists twice (`services/worker/.../analytics.py`, `apps/web/src/lib/returns.ts`). Keep them in step; both have tests (`pnpm test`).
- Never screenshot or snapshot the "me" portfolio into the repo. Browser output belongs outside it; delete it afterwards.
- Test servers started by Claude use port 3317, not 3100: other local projects (kikailearn-portal) left service workers on 3100 that hijack the page. Stop the server afterwards.
- Daily refresh steps live in `services/worker/src/sunday_worker/service.py` (`sunday refresh`), shared by `scripts/daily-refresh.ps1` and the cloud worker (`sunday serve`). Cloud setup: `docs/DEPLOY.md`.
- Pages and Server Functions get the portfolio slug from `currentSlug()` (`lib/auth.ts`), which checks the login and the invite (`users` table). Never read `PORTFOLIO_SLUG` directly in new code; it only picks the portfolio locally when the login is off.
- Multi-user: every worker call that touches personal data takes the signed-in person's slug from the web (`--slug` / `"slug"` in the body). Private tables (`portfolio_imports`, `kite_trade_log`) are keyed by portfolio; laptop-only imports go to "me".
- `services/worker` is Python 3.12. Venv at `services/worker/.venv`. Run tests with `.venv/Scripts/python -m pytest -q`.

## Hard rules
- Never commit, print in full, or copy anywhere outside `private/` any real statement, holdings file, PAN, folio or demat number. Use `data/demo/` for examples and fixtures.
  - One exception (Adi, 2026-12-11): the in-app statement upload (`/api/statement` → worker `import-statement`) may pass a CAS PDF and its password through Vercel and Cloud Run **memory only**. Never write them to disk, logs, responses or the DB; only the importer's PII-free summary is saved.
  - Second exception (Adi, 2026-12-11): Connect Gmail stores, per person, their PAN (the statements' password) and their Google refresh token (Gmail read-only), **sealed** with `SUNDAY_DATA_KEY` (AES-256-GCM, `lib/sealed.ts` / `sealed.py`) in `gmail_connections`. Never in plain text, logs or responses; opened only in memory for one sync; deleted on disconnect. The sync searches only statement senders (`gmail_sync.SENDER_DOMAINS`) and supported brokers' monthly statements and contract notes (`BROKER_STATEMENTS`, `BROKER_DOMAINS`, Adi 2026-12-11), uses an email only if Gmail reports DKIM pass for that domain, and stores only message ids and outcomes, never email content.
- Importers strip PII at the boundary (see `cas_import.py`). New importers must do the same and get a "no PII survives" test.
- No price predictions or buy/sell advice in product copy or prompts. Scenarios, what-ifs and tone tracking are fine.
- News: store headline, link and our own summary only. Don't scrape full articles from publishers.
- Fetching: identify honestly (`sunday-portfolio/0.1` User-Agent). If a site blocks scripts, don't retry, spoof a browser or work around it. Fall back to a manual download into `data/disclosures/inbox/`.
- Every LLM feature gets tracing and at least a few eval cases when it's built, not later.
- LLM: Claude API with Adi's own key (`ANTHROPIC_API_KEY` in `.env`), default `claude-haiku-5-5` (Adi: "don't use high costing models"), through `llm.py`. Claude Haiku is also the checker/judge; Gemini is kept only as an optional provider. No other paid providers without asking. Real cost is logged per call in `llm_traces.cost_usd`; say what a bulk run or eval will cost before running it.
- Data to LLMs: public-only prompts are built from public-only types (like `PublicCompanyContext`) with `send_to_cloud_ok=True`. Holdings and amounts may go to Claude (Adi's decision, 2026-12-09), but only with `contains_personal_data=True`; Gemini refuses those in code.
- Generated text shown to Adi goes through `verify.check_claims` first (claims the source doesn't support are dropped), and gets an eval with raw and shown faithfulness.
- All LLM calls go through `llm.generate()` so they're traced in `llm_traces`.
