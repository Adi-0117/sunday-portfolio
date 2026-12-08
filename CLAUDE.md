# Sunday Portfolio: notes for Claude

- Roadmap and settled decisions: `docs/PLAN.md`. Tick items off there as they land.
- `apps/web` is Next.js 16. Read `apps/web/AGENTS.md` and the bundled docs in `node_modules/next/dist/docs/` before writing Next code.
- DB: Postgres in Docker on port 5442 (`docker compose up -d`). Schema source of truth is `apps/web/src/db/schema.ts`; change it, then `pnpm db:generate && pnpm db:migrate`. The worker writes with plain SQL (`db.py`).
- One `.env` at the repo root, shared by the web app, drizzle-kit and the worker.
- Return maths exists twice (`services/worker/.../analytics.py`, `apps/web/src/lib/returns.ts`). Keep them in step; both have tests (`pnpm test`).
- Never screenshot or snapshot the "me" portfolio into the repo. Browser output belongs outside it; delete it afterwards.
- `services/worker` is Python 3.12. Venv at `services/worker/.venv`. Run tests with `.venv/Scripts/python -m pytest -q`.

## Hard rules
- Never commit, print in full, or copy anywhere outside `private/` any real statement, holdings file, PAN, folio or demat number. Use `data/demo/` for examples and fixtures.
- Importers strip PII at the boundary (see `cas_import.py`). New importers must do the same and get a "no PII survives" test.
- No price predictions or buy/sell advice in product copy or prompts. Scenarios, what-ifs and tone tracking are fine.
- News: store headline, link and our own summary only. Don't scrape full articles from publishers.
- Fetching: identify honestly (`sunday-portfolio/0.1` User-Agent). If a site blocks scripts, don't retry, spoof a browser or work around it. Fall back to a manual download into `data/disclosures/inbox/`.
- Every LLM feature gets tracing and at least a few eval cases when it's built, not later.
