# The Sunday worker as a private Hugging Face Space (Docker, free CPU).
# This file and README.md are the whole Space repo: the code comes from the public GitHub
# repo at build time, and secrets (database URL, API keys, WORKER_TOKEN) are Space secrets.
# Rebuilt by .github/workflows/deploy-worker.yml when services/worker changes.

FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*

# Spaces run as user 1000.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    SUNDAY_MODEL_CACHE=/home/user/models
WORKDIR /home/user

ARG REPO=https://github.com/Adi-0117/sunday-portfolio.git
ARG REF=main
RUN git clone --depth 1 --branch "$REF" "$REPO" app
RUN pip install --no-cache-dir --user -e app/services/worker

# Download the embedding model now, so the first question after a restart isn't slow.
RUN python -c "from sunday_worker.rag import embed_query; embed_query('warm up')"

EXPOSE 7860
CMD ["sunday", "serve", "--host", "0.0.0.0", "--port", "7860"]
