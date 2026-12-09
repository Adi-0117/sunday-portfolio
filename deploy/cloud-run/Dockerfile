# The Sunday worker on Google Cloud Run (`sunday serve`).
# scripts/deploy-worker.ps1 builds this from a temporary folder holding only `git archive`
# of services/worker and data/demo, so only committed code goes up: never .env, private/
# or anything else gitignored. Settings (database URL, API keys, WORKER_TOKEN) are Cloud Run
# environment variables.

FROM python:3.12-slim

RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    SUNDAY_MODEL_CACHE=/home/user/models
WORKDIR /home/user

# Same layout as the repo, so paths relative to the repo root keep working.
COPY --chown=user services/worker app/services/worker
COPY --chown=user data/demo app/data/demo
RUN pip install --no-cache-dir --user -e app/services/worker

# Download the search models now, so the first question after a cold start isn't slow.
RUN python -c "from sunday_worker.rag import embed_query, rerank_scores; embed_query('warm up'); rerank_scores('warm', ['up'])"

# Cloud Run says which port to listen on in $PORT.
CMD sunday serve --host 0.0.0.0 --port ${PORT:-8080}
