# Sunday Portfolio

Learn finance through your own money. Sunday reads your Indian mutual fund and stock statements, shows the companies you actually own (including the ones inside your funds), and explains the news around them, ranked by how much of your money each story touches. Every AI-written sentence is checked against its source before you see it, and every AI feature has an eval.

It's a working app with a small group of invited users, not a demo: statements arrive by Gmail or upload, prices and news refresh every morning, and each person's portfolio is their own.

## What it does

- **Your whole portfolio in one place.** Reads CAMS/KFintech and CDSL/NSDL statements (every fund and every stock, across brokers), Groww's monthly demat statement and Zerodha contract notes, from a connected Gmail or an upload. Returns use XIRR; under a year, plain gain.
- **Look-through.** Opens each fund's monthly SEBI portfolio disclosure, so you see every company you own and through which funds, plus who your debt funds lend to.
- **News that's about your money.** Market news is tagged to companies and ranked by rupees exposed. AI story cards say what happened, why it matters to you, and what to watch.
- **Today.** A two-minute daily brief: the five stories touching the most of your money, then a word of the day. A weekly quiz and streaks keep it a habit.
- **Ask anything.** Questions about companies or your own portfolio, answered from retrieved documents and your holdings with citations.
- **Jargon you can tap.** 51 beginner terms, explained with your own holdings as the example, with spaced-repetition review.
- **Story mode and tone.** Running stories about a company in date order, and how management's tone moved across earnings calls.

No price predictions or buy/sell advice anywhere, by design: Sunday explains and shows.

## How the AI is kept honest

1. **Code retrieves, the model writes.** Each feature is a fixed workflow, not an agent: code gathers the source (headlines, filings, transcripts, the person's holdings), then one Claude Haiku call writes from it. That makes it predictable and testable.
2. **Nothing is shown unchecked.** A separate checker call re-reads each claim against the source and drops what it can't support. Numbers must appear in the source, and quotes must match it word for word; both are checked in code.
3. **Every feature has an eval, written with it.** Golden cases with traps (a plan that must stay a plan, two events that must not be linked as cause and effect, a question the documents can't answer). Faithfulness is measured twice: as the model wrote it, and as shown after the checker.
4. **Every call is traced.** Prompt, output, model version, tokens, latency and real cost go into `llm_traces`; `sunday cost-report` gives p50/p95 latency and cost per feature. Each person's questions are attributed to them, and capped at 20 a day.

## Eval results

Latest runs, December 2026. Generator and judge: `claude-haiku-5-5`. Raw is what the model wrote; shown is after the checker. Every run is reproducible with the command listed (results land in `evals/results/`).

| Feature | Command | Cases | Result | Cost of the run |
|---|---|---|---|---|
| Retrieval (hybrid search, fixed chunks) | `eval-retrieval` | 32 | Hit@1 81%, Hit@5 100%, MRR@10 0.881 | $0 (local) |
| Ask: answers with citations | `eval-ask` | 10 | 10/10 correct, 2/2 refusals right, 81% raw faithful (unsupported sentences removed before showing), median 3.9 s | $0.010 |
| Ask about a story | `eval-story-ask` | 6 | 100% faithful raw and shown, refusals 100%, reasoning kept apart from facts 100% | $0.009 |
| Company explainers | `eval-explainers` | 5 | Quotes grounded 100%, faithful 92% raw → 100% shown | $0.009 |
| News story cards | `eval-stories` | 9 | Numbers grounded 100%, faithful 94% raw → 100% shown | $0.004 |
| Today (world news) | `eval-world` | 4 | Faithful 93% raw → 98% shown, traps kept out 100%, "said to" kept as "said to" 100% | $0.005 |
| Story so far | `eval-threads` | 5 | Faithful 91% raw → 100% shown, invented cause-and-effect links 0 | $0.002 |
| Weekly quiz | `eval-quiz` | 6 | 6/6 kept; right answer supported 100%, every wrong answer unsupported 100% | $0.003 |
| Earnings-call tone | `eval-tone` | 6 | Stance exact 93%, within one step 100%, "not discussed" right 67% | $0.005 |
| Claim checker itself | `eval-checker` | 10 | Caught 5/5 unsupported claims, passed 5/5 supported | $0.001 |
| News tagging (no AI) | `pytest tests/test_news.py` | 29 + 16 | Precision 1.00, recall 1.00; tips and stock calls flagged 16/16 | $0 |
| Company → Wikipedia match (no AI) | `eval-profiles` | 25 | 25/25 | $0 |

A full run of every AI eval costs about **$0.05**. A real Ask question costs about $0.001.

**Caveats.** These sets are small, and most were used while building the feature, so read them as regression tests rather than benchmarks. The retrieval questions were generated from the corpus. The tagging and matcher sets were tuned on themselves; new real misses get added as cases.

<details>
<summary>Retrieval: every strategy measured</summary>

32 generated questions, each with a known answer passage, over 8 articles.

| Chunking | Search | Hit@1 | Hit@5 | MRR@10 | Median |
|---|---|---|---|---|---|
| fixed (180 words) | keyword | 56% | 97% | 0.717 | 15 ms |
| fixed | vector | 78% | 100% | 0.871 | 31 ms |
| fixed | hybrid | 81% | 100% | 0.881 | 32 ms |
| fixed | hybrid + rerank | 91% | 100% | 0.953 | 1.7 s |
| by headings | hybrid | 59% | 94% | 0.745 | 47 ms |
| by headings | hybrid + rerank | 94% | 100% | 0.964 | 1.6 s |

Ask uses fixed chunks with hybrid search and no reranking. It reads the top 6 passages, and hybrid already puts the answer in the top 5 every time, so reranking would mostly reorder what Claude reads, for 1.7 s more on a CPU.
</details>

<details>
<summary>What the evals caught</summary>

- **A reversed comparison passed the quote check.** An explainer said "HDFC Bank is larger than SBI by assets"; every quote was real, the claim was backwards. That's why the separate claim checker exists (raw 92% → shown 100%).
- **"Said to sell" became "reportedly sold."** Plans turning into facts. Fixed in the prompt and the checker's rubric; three modality cases were added.
- **Category "peers".** Explainers called "FMCG companies in India" peers. Now measured as "specific peers".
- **True sentences dropped over date formats.** Sources wrote "05 December", the model wrote "5 December", and the number check saw a new "5". Dates are normalised now.
- **The quiz offered true figures as wrong answers.** The checker rejected the question (5/6 kept); the prompt now forbids it.
- **The tone checker read too little.** It checked each label only against the text near its quote and kept 9 of 36 real labels; with the whole transcript it keeps 35 of 36.
- **A local model was too slow.** qwen3.5:9b on a laptop CPU took 10.4 minutes for one explainer, against about 3 s on an API, so the project uses the Claude API.
</details>

## Architecture

```mermaid
flowchart LR
  browser[Browser] --> web["Web app<br/>Next.js 16 on Vercel"]
  web -- "Drizzle" --> db[("Postgres + pgvector<br/>Neon")]
  web -- "HTTPS + shared token" --> worker["Worker<br/>Python 3.12 on Cloud Run"]
  gha["GitHub Actions<br/>08:00 IST"] -- "signed ping" --> worker
  worker --> db
  worker --> claude["Claude Haiku<br/>via llm.generate()"]
  worker --> gmail["Gmail API<br/>read-only"]
  worker --> sources["RSS news, AMFI fund prices,<br/>BSE stock prices, fund disclosures"]
  claude -. "every call traced<br/>(llm_traces)" .-> db
```

- **Web (`apps/web`):** pages, Google sign-in, invites, uploads and Server Actions. Every page gets the person's portfolio from `currentSlug()`, which checks the login and the invite next to the data.
- **Worker (`services/worker`):** statement importers, merge and return maths, news tagging, retrieval, every AI feature and its eval. Called per request by the web app, and once each morning for the shared refresh (prices, news, story cards, Gmail statements).
- **Retrieval:** BAAI/bge-small-en-v1.5 embeddings via fastembed (CPU, free) in pgvector, combined with Postgres full-text search by reciprocal rank fusion. An optional local cross-encoder reranks.
- **Return maths** exists in Python and TypeScript; both have tests and are kept in step.

## Privacy and security

- **PII stripped at the boundary.** Every importer drops name, PAN, address, phone and raw account numbers before anything is saved, and each has a "no PII survives" test. Accounts are kept only as salted hashes.
- **Sealed secrets.** For Connect Gmail, the person's PAN (their statements' password) and Google refresh token are encrypted with AES-256-GCM, opened only in memory for one sync, and deleted on disconnect.
- **Gmail is read narrowly.** Only statement senders and supported brokers are searched, and an email is used only if Gmail itself reports a DKIM pass for that sender's domain. Only message ids and outcomes are stored, never email content.
- **Consent, export and delete.** People agree to what's kept at first sign-in, can download everything as JSON, and can delete their account and data (Gmail access is revoked at Google too). AI questions, which include holdings, are deleted after 90 days.
- **Guardrails in git.** A pre-commit hook blocks PAN-shaped strings and private files. Real data lives only in `private/` (ignored); fixtures and the demo portfolio in `data/demo/` are synthetic.
- **Honest fetching.** Scripts identify themselves (`sunday-portfolio/0.1`), and sites that block scripts get a manual download instead of a workaround. News keeps only headline, link and Sunday's own summary.

## Tech stack

Next.js 16, React 19, TypeScript, Tailwind, Drizzle ORM · Python 3.12, FastAPI, psycopg, casparser, pypdf, fastembed · Postgres 17 + pgvector (Neon) · Claude Haiku (Anthropic API) · Vercel, Google Cloud Run, GitHub Actions.

## Run it locally

You need Docker, Node with pnpm, and Python 3.12. This runs on the synthetic demo portfolio; no real data is needed.

```bash
git config core.hooksPath .githooks          # once per clone: blocks committing private data
cp .env.example .env                         # set SUNDAY_ACCOUNT_SALT to something random
docker compose up -d                         # Postgres 17 + pgvector on localhost:5442
(cd apps/web && pnpm install && pnpm db:migrate)

cd services/worker
python -m venv .venv && .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
pytest
sunday load --demo                           # demo portfolio -> database

cd ../../apps/web && pnpm dev                # http://localhost:3000/portfolio
```

The AI features need `ANTHROPIC_API_KEY` in `.env`. `sunday news`, `sunday holdings`, `sunday nav-history`, `sunday stock-prices` and `sunday profiles` fetch the public data; `sunday refresh` runs the whole daily refresh. Deploying to the cloud is in [docs/DEPLOY.md](docs/DEPLOY.md).

<details>
<summary>Using your own statements locally</summary>

1. Put your CAMS (detailed) and CDSL/NSDL CAS PDFs in `private/statements/` (ignored by git).
2. `sunday import-cas ../../private/statements/<file>.pdf` asks for the PDF password. Output lands in `private/portfolio/` with personal details removed.
3. Optional: the Zerodha tradebook (Console → Reports → Tradebook) for stock history, via `sunday import-tradebook`.
4. `sunday load --me`, set `PORTFOLIO_SLUG=me` in `.env`, and open `/portfolio`.

In the deployed app, people upload statements in the browser or connect Gmail instead.
</details>

## Repo layout

```
apps/web/          Next.js app: pages, API routes, Server Actions, schema (src/db/schema.ts)
services/worker/   Python worker: importers, merge, analytics, news, RAG, AI features, evals
evals/             Golden cases for every eval, and results/ from each run
data/demo/         Synthetic demo portfolio and test fixtures (safe to commit)
private/           Real data. Ignored by git, never committed
docs/              PLAN.md (roadmap and decisions), DEPLOY.md
scripts/           Deploy and daily-refresh scripts
```

Roadmap and the decisions behind it: [docs/PLAN.md](docs/PLAN.md).
