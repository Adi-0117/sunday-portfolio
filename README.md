# Sunday Portfolio

Learn finance through your own money. Import your mutual fund and stock statements, see the companies you actually own through your SIPs, and read news and explanations ranked by how much of your money they touch.

> Work in progress. See [docs/PLAN.md](docs/PLAN.md) for the roadmap.

## Layout

```
apps/web/          Next.js app (UI + API routes)
services/worker/   Python: statement import, analytics, ingestion, RAG + evals
data/demo/         Synthetic demo portfolio (safe to commit)
private/           Your real data. Gitignored, never committed
docs/              Plan and design notes
```

## Quick start

```bash
git config core.hooksPath .githooks          # once per clone: blocks committing private data
cp .env.example .env                         # then set SUNDAY_ACCOUNT_SALT to something random
docker compose up -d                         # Postgres 17 + pgvector on localhost:5442
(cd apps/web && pnpm install && pnpm db:migrate)

cd services/worker
python -m venv .venv && .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
pytest
python -m sunday_worker.demo_seed            # regenerates data/demo/portfolio.json
sunday summary ../../data/demo/portfolio.json
sunday load --demo                           # demo portfolio -> database

cd ../../apps/web && pnpm dev                # http://localhost:3000/portfolio
```

### Import your own statements

1. Download a **detailed** CAS PDF from CAMS (covers CAMS + KFintech funds) and your CDSL CAS.
2. Put them in `private/statements/`.
3. `sunday import-cas ../../private/statements/<file>.pdf` (prompts for the PDF password).

Output lands in `private/portfolio/` with personal identifiers stripped. Then:

4. `sunday load --me` merges your latest statements into the database and pulls today's fund prices from AMFI.
5. Set `PORTFOLIO_SLUG=me` in `.env` and open `/portfolio`.
6. `sunday news` fetches market news and tags stories to your companies. `sunday holdings` looks inside your funds (monthly SEBI disclosures), `sunday nav-history` fetches daily prices for what-ifs, and `sunday profiles` adds company background.

### Evals

`sunday eval-profiles` scores the company→Wikipedia matcher on `evals/profile_matching.json`.
`sunday eval-explainers` and `sunday eval-stories` score the AI company explainers and news story cards: quotes and numbers checked in code, plus faithfulness judged claim by claim. `sunday eval-report` prints the comparison. Latest (Claude Haiku 5.5, Dec 2026):

| Generator | Judge | Cases ok | Grounded | Must-mention | Specific peers | Faithful (raw) | Faithful (shown) | Banned | Median latency | Cost |
|---|---|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | gemma-4-26b-a4b-it | 5/5 | 100% | 100% | 100% | – | 100% | 0 | 3.6 s | $0.0000 |
| claude-haiku-5-5 | claude-haiku-5-5 | 5/5 | 100% | 100% | 100% | 92% | 100% | 0 | 4.1 s | $0.0092 |

"Raw" is as the model wrote it; "shown" is after the app's own check removes claims the source doesn't support. A local model (qwen3.5:9b via Ollama, laptop CPU) took 10.4 min for one explainer and was dropped.

The AI features need `ANTHROPIC_API_KEY` in `.env`.

`sunday eval-checker` tests the claim checker itself against known-good and known-bad claims (latest: 10/10).

### Daily refresh

`scripts/daily-refresh.ps1` updates prices, news and story cards (and fund holdings on Mondays). To run it every morning at 8:00, run `scripts/install-schedule.ps1` once; remove it with `schtasks /Delete /TN "SundayPortfolio\DailyRefresh" /F`.

## Privacy

Real statements and holdings never leave your machine or enter git. The importer drops name, PAN, contact details and raw account numbers at the parsing boundary. Accounts are kept only as salted hashes (`SUNDAY_ACCOUNT_SALT`).
