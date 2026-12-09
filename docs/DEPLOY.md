# Running Sunday in the cloud (one user)

Roadmap step 2: use the app from any device. Everything here is on free tiers.

```
phone / laptop ──► Vercel (Next.js, GitHub sign-in for Adi only)
                      │  pages read the database directly
                      ├──► Neon Postgres + pgvector (your private data)
                      │  Ask, "Refresh from Zerodha", refresh-on-open
                      └──► private Hugging Face Space: `sunday serve` (Python worker)
                                 ▲ X-Worker-Token + HF token on every call
GitHub Actions ── 08:00 IST ─────┘ signed "refresh now" ping (prints only the HTTP status)
```

- **Login.** `src/proxy.ts` sends anyone without a valid session to `/login`; `currentSlug()` checks the session again next to every data read and Server Function. Sign-in is GitHub OAuth, allowed only for GitHub user id `AUTH_ALLOWED_GITHUB_ID`. The session is an HMAC-signed cookie (30 days). A deployment missing any auth setting refuses to serve data (503), never serves it open.
- **Worker.** The same Python code as on the laptop, as a web service. Every route but `/health` needs `X-Worker-Token`; the Space is private, so Hugging Face also demands an HF token first. Its logs are private.
- **Scheduled jobs.** This repo is public, so Action logs are public: `daily-refresh.yml` only pings `/refresh` and prints the status code. `deploy-worker.yml` rebuilds the Space when `services/worker` changes.
- **Data.** Statement summaries (no PAN, folio or demat numbers) and the Zerodha trade log are in the database (`portfolio_imports`, `kite_trade_log`), so the cloud can re-merge after a Zerodha refresh. Statement PDFs stay on the laptop; import new ones there (`sunday import-cas` with `DATABASE_URL` pointing at Neon), or by browser upload in step 3.
- **Laptop.** Keeps working as before against the local Docker database.

## Settings

| Where | Name | Value |
|---|---|---|
| HF Space secrets | `DATABASE_URL` | Neon **direct** connection string |
| | `ANTHROPIC_API_KEY`, `SUNDAY_ACCOUNT_SALT` | same as the laptop's `.env` (the salt must match, or account refs won't line up) |
| | `KITE_API_KEY`, `KITE_API_SECRET` | the *cloud* Kite app's keys |
| | `WORKER_TOKEN` | random, 32+ chars |
| | `PORTFOLIO_SLUG` | `me` |
| Vercel env | `DATABASE_URL` | Neon **pooled** connection string (`-pooler`) |
| | `PORTFOLIO_SLUG` | `me` |
| | `WORKER_URL` | `https://<hf-user>-sunday-worker.hf.space` |
| | `WORKER_TOKEN` | same as the Space |
| | `HF_TOKEN` | fine-grained HF token, **read** access to the Space |
| | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | the GitHub OAuth app |
| | `AUTH_SECRET` | random, 32+ chars |
| | `AUTH_ALLOWED_GITHUB_ID` | `131229924` (Adi-0117) |
| | `KITE_API_KEY`, `KITE_REDIRECT_URL` | cloud Kite app's key; `https://<app>.vercel.app/api/kite/callback` |
| GitHub secrets | `WORKER_URL`, `WORKER_TOKEN`, `HF_TOKEN` | as above |
| | `HF_DEPLOY_TOKEN` | HF token with **write** access to the Space |
| GitHub variables | `HF_SPACE` | `<hf-user>/sunday-worker` |

## Setup order

1. **Adi:** create accounts and keys (Neon project, two HF tokens), `vercel login`; put the values in the repo's `.env` (never in chat): `CLOUD_DATABASE_URL`, `CLOUD_DATABASE_URL_POOLED`, `HF_DEPLOY_TOKEN`, `HF_READ_TOKEN`.
2. **Claude:** `scripts/copy-db-to-cloud.ps1`; create the Space and its secrets; GitHub secrets; Vercel project, env and first deploy. Result: the app's URL.
3. **Adi:** with that URL, a GitHub OAuth app and a second (free, Personal) Kite app; keys into `.env`: `CLOUD_AUTH_GITHUB_ID`, `CLOUD_AUTH_GITHUB_SECRET`, `KITE_CLOUD_API_KEY`, `KITE_CLOUD_API_SECRET`.
4. **Claude:** set those, redeploy, check sign-in, Ask, refresh and Zerodha end to end.

Why a second Kite app: a Kite app has one redirect URL, so the laptop keeps its own (`127.0.0.1:3000`) and the cloud gets its own.
