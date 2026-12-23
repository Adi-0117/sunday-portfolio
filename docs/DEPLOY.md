# Running Sunday in the cloud (one user)

Live: https://sunday-portfolio-alpha.vercel.app (web, Vercel `sin1`) and a Cloud Run worker in `asia-southeast1`, Google project `sundayportfolio`.

Roadmap step 2: use the app from any device. Vercel and Neon are on free plans; the worker
runs on Google Cloud Run, whose free tier covers one person's use but needs a billing
account (a card) on the Google Cloud project. Set a budget alert on it.

```
phone / laptop ──► Vercel (Next.js, Google sign-in for Adi only)
                      │  pages read the database directly
                      ├──► Neon Postgres + pgvector (your private data)
                      │  Ask, "Refresh from Zerodha", refresh-on-open
                      └──► Google Cloud Run: `sunday serve` (Python worker)
                                 ▲ X-Worker-Token on every call
GitHub Actions ── 08:00 IST ─────┘ signed "refresh now" ping (prints only the HTTP status)
```

- **Login.** `src/proxy.ts` sends anyone without a valid session to `/login`; `currentSlug()` checks the session again next to every data read and Server Function. Sign-in is Google (OpenID Connect, scope `openid email`), allowed only for the verified email in `AUTH_ALLOWED_EMAIL`; the ID token's issuer, audience, expiry and nonce are checked. The session is an HMAC-signed cookie (30 days). A deployment missing any auth setting refuses to serve data (503), never serves it open.
- **Worker.** The same Python code as on the laptop, as a web service. Its URL is public, so `WORKER_TOKEN` (32+ random characters, compared in constant time) is the gate on every route but `/health`; the docs pages are off. Its logs are private to the Google Cloud project. It scales to zero when idle and runs one instance at most; CPU stays on while an instance is up, so a refresh started by `/refresh` finishes after the answer has gone back.
- **Deploying the worker.** `scripts/deploy-worker.ps1` uploads `git archive HEAD services/worker data/demo` plus `deploy/cloud-run/Dockerfile`: committed files only, so nothing from `private/` or `.env` reaches Google's build. Commit first; uncommitted worker changes are not deployed. Settings go from `.env` to Cloud Run through a temporary file that is deleted afterwards. Rerun the script after worker changes.
- **Deploying the web app.** `scripts/deploy-web.ps1` uploads `git archive HEAD apps/web` to Vercel (production), committed files only. `apps/web/vercel.json` pins the framework and the Singapore region. Changing a Vercel env value needs a redeploy.
- **Scheduled jobs.** `daily-refresh.yml` only pings `/refresh` and prints the status code; all output stays in the worker's private logs. The repo is private today, but it is meant to become a public showcase, and then its Action logs will be public too.
- **Data.** Statement summaries (no PAN, folio or demat numbers) and the Zerodha trade log are in the database (`portfolio_imports`, `kite_trade_log`), so the cloud can re-merge after a Zerodha refresh. Statement PDFs stay on the laptop; import new ones there (`sunday import-cas` with `DATABASE_URL` pointing at Neon), or by browser upload in step 3.
- **Laptop.** Keeps working as before against the local Docker database.

## Settings

| Where | Name | Value |
|---|---|---|
| Cloud Run env (set by the deploy script) | `DATABASE_URL` | Neon **direct** connection string (`CLOUD_DATABASE_URL`) |
| | `ANTHROPIC_API_KEY`, `SUNDAY_ACCOUNT_SALT` | same as the laptop's `.env` (the salt must match, or account refs won't line up) |
| | `KITE_API_KEY`, `KITE_API_SECRET` | the *cloud* Kite app's keys (`KITE_CLOUD_*`), once they exist |
| | `SUNDAY_DATA_KEY` | `CLOUD_DATA_KEY`: 32 random bytes, base64; opens sealed Gmail tokens and PANs. Same value on Vercel. Losing it means everyone reconnects Gmail |
| | `AI_DAILY_QUESTIONS` | optional; AI questions per person per day (default 20, admins uncapped). Set the same on Vercel so the "left today" count matches |
| | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | same Google OAuth client as Vercel's (`CLOUD_AUTH_GOOGLE_*`), to refresh Gmail access |
| | `WORKER_TOKEN` | `CLOUD_WORKER_TOKEN` |
| Vercel env | `DATABASE_URL` | Neon **pooled** connection string (`-pooler`) |
| | `WORKER_URL` | the Cloud Run URL (`CLOUD_WORKER_URL`) |
| | `WORKER_TOKEN` | same as Cloud Run |
| | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client, type Web application, in project `sundayportfolio` (redirect URI exactly `https://<app>/api/auth/callback`) |
| | `AUTH_SECRET` | random, 32+ chars (`CLOUD_AUTH_SECRET`) |
| | `AUTH_ALLOWED_EMAIL` | the first admin (`CLOUD_AUTH_ALLOWED_EMAIL`): signs in without an invite and gets the "me" portfolio. Everyone else is invited from `/people` |
| | `KITE_API_KEY`, `KITE_REDIRECT_URL` | cloud Kite app's key; `https://<app>.vercel.app/api/kite/callback` |
| | `SUNDAY_DATA_KEY` | same as Cloud Run (`CLOUD_DATA_KEY`) |
| | `AI_DAILY_QUESTIONS` | optional; same as Cloud Run |
| | `SUNDAY_GUEST_VIEW` | optional; `demo` lets signed-out visitors look at every page on the demo portfolio (`viewerSlug()`); uploads, connections, refresh and AI questions still need a sign-in. Remove it and redeploy to close the view |
| | `NEXT_PUBLIC_SUNDAY_SHELL` | `hotel` turns the hotel redesign on (read at build time) |
| GitHub secrets | `WORKER_URL`, `WORKER_TOKEN` | as above |

## Setup order

1. **Adi:** Neon project; a Google Cloud project with billing and a budget alert; `gcloud auth login` and `vercel login`. Values go in the repo's `.env` (never in chat): `CLOUD_DATABASE_URL`, `CLOUD_DATABASE_URL_POOLED`, `GCP_PROJECT`.
2. **Claude:** `scripts/copy-db-to-cloud.ps1`; enable the Cloud Run APIs (`run`, `cloudbuild`, `artifactregistry`) and run `scripts/deploy-worker.ps1`; GitHub secrets; Vercel project, env and first deploy. Result: the app's URL.
3. **Adi:** with that URL, a Google OAuth client and a second (free, Personal) Kite app; keys into `.env`: `CLOUD_AUTH_GOOGLE_ID`, `CLOUD_AUTH_GOOGLE_SECRET`, `CLOUD_AUTH_ALLOWED_EMAIL`, `KITE_CLOUD_API_KEY`, `KITE_CLOUD_API_SECRET`.
4. **Claude:** set those, redeploy both, check sign-in, Ask, refresh and Zerodha end to end.

Why a second Kite app: a Kite app has one redirect URL, so the laptop keeps its own (`127.0.0.1:3000`) and the cloud gets its own.

Why not Hugging Face Spaces (the first plan): since 2026 Docker Spaces on free hardware need a paid PRO account.

## Connect Gmail (Google Cloud console, project `sundayportfolio`)

1. Enable the Gmail API (`gcloud services enable gmail.googleapis.com`).
2. OAuth client: add the redirect URI `https://<app>/api/gmail/callback` next to the login one.
3. OAuth consent screen: add the scope `.../auth/gmail.readonly` under Data access, and set publishing status to **In production**. In "Testing", Google expires refresh tokens after 7 days, so the daily check would stop. Unverified, it's capped at 100 people and shows "Google hasn't verified this app"; past that it needs Google's verification and a yearly security assessment.

