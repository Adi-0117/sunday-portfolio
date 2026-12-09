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

Output lands in `private/portfolio/` with personal identifiers stripped. For what you paid for your stocks, also download the Zerodha tradebook (Console → Reports → Tradebook, segment Equity, one file per financial year) into `private/statements/` and run `sunday import-tradebook ../../private/statements/<file>.csv [more files]`. Only date, buy/sell, quantity and price are kept. Then:

4. `sunday load --me` merges your latest statements into the database and pulls today's fund prices from AMFI.
   - **Zerodha, automatically:** create a free *Personal* app at developers.kite.trade with redirect URL `http://127.0.0.1:3000/api/kite/callback`, and put `KITE_API_KEY` / `KITE_API_SECRET` in `.env`. Then "Refresh from Zerodha" on `/portfolio` logs in on Zerodha's own page (once per day, as Zerodha requires) and pulls stock and Coin fund holdings, today's trades and the week's fund orders. No Zerodha token is stored, and trades are kept in `private/portfolio/kite-trades.jsonl` without IDs.
5. Set `PORTFOLIO_SLUG=me` in `.env` and open `/portfolio`.
6. `sunday news` fetches market news and tags stories to your companies. `sunday holdings` looks inside your funds (monthly SEBI disclosures), `sunday nav-history` fetches daily fund prices for what-ifs, `sunday stock-prices` fetches stock closing prices from BSE, and `sunday profiles` adds company background.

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

### Ask anything (RAG)

`/ask` answers questions from the indexed documents and, for "my portfolio" questions, from your own holdings and price moves. The code retrieves passages, then one Claude Haiku call answers with the API's native citations. The claim checker removes any sentence the sources don't support.

- **Index:** `sunday rag-ingest` indexes the Wikipedia articles and news already stored. For transcripts and annual reports, download the PDFs in a browser into `data/corpus/inbox/` (gitignored), then run `sunday ingest-docs`. The command reads the company, quarter ("Q2 FY27") and document type from the file. The exchanges block scripts, so these come in by hand.
- **Embeddings:** BAAI/bge-small-en-v1.5 via fastembed on the CPU, stored in pgvector. Search combines vectors and Postgres full-text search with reciprocal rank fusion. A local cross-encoder reranker is optional.
- **Tone:** `sunday tone` labels how management sounded on six topics in each earnings call. Each label must come with a sentence found word for word in the transcript and pass the claim checker. Company pages show how the tone moved from quarter to quarter.

Retrieval (`sunday eval-retrieval`: 32 generated questions with a known answer passage, 8 articles):

| Chunking | Search | Hit@1 | Hit@5 | MRR@10 | Median |
|---|---|---|---|---|---|
| fixed (180 words) | keyword | 56% | 97% | 0.717 | 15 ms |
| fixed | vector | 78% | 100% | 0.871 | 31 ms |
| fixed | hybrid | 81% | 100% | 0.881 | 32 ms |
| fixed | hybrid + rerank | 91% | 100% | 0.953 | 1.7 s |
| by headings | hybrid | 59% | 94% | 0.745 | 47 ms |
| by headings | hybrid + rerank | 94% | 100% | 0.964 | 1.6 s |

Ask uses fixed chunks with hybrid search, no reranking. It reads the top 6 passages, and hybrid already puts the answer in the top 5 every time, so reranking would mostly reorder what Claude reads, for 1.7 s more on a laptop CPU.

Answers (`sunday eval-ask`, 10 questions including 2 the documents can't answer): 10/10 correct, both refusals right, 81% of sentences supported as written (the rest are removed before showing), median 3.9 s, about $0.001 per question.

Tone (`sunday eval-tone`, 6 synthetic calls with hand labels and traps): 93% exact stance, 100% within one step, 67% right on topics a call never mentions, $0.005 for the run. On 6 real transcripts (KFintech and Mastek, Q4 FY26 to Q2 FY27, from the companies' own sites), 35 of 36 labels passed both checks. The first version checked each label only against the text near its quote and kept 9 of 36; the summaries drew on the whole call, so the checker now reads the whole transcript.

`sunday cost-report` gives cost and p50/p95 latency per AI feature from the trace table.

### Daily refresh

`scripts/daily-refresh.ps1` updates prices, news and story cards (and fund holdings on Mondays). To run it every morning at 8:00, run `scripts/install-schedule.ps1` once; remove it with `schtasks /Delete /TN "SundayPortfolio\DailyRefresh" /F`.

## Privacy

Real statements and holdings never leave your machine or enter git. The importer drops name, PAN, contact details and raw account numbers at the parsing boundary. Accounts are kept only as salted hashes (`SUNDAY_ACCOUNT_SALT`).
