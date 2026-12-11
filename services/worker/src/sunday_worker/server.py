"""The worker as a small private web service, for the cloud (`sunday serve`).

The web app calls it for Ask and "Refresh from Zerodha"; a daily GitHub Action calls
/refresh. Every route except /health needs the shared secret in X-Worker-Token, compared
in constant time; with no WORKER_TOKEN set, every call is refused. In the cloud it runs on
Google Cloud Run (deploy/cloud-run), where the token is the only gate, so it must be long
and random.

Nothing personal is ever written to a response that isn't for the signed-in owner, and the
interactive docs pages are off.
"""

from __future__ import annotations

import hmac
import json
import logging
import os
import queue
import threading

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

log = logging.getLogger("sunday.server")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
_refresh_lock = threading.Lock()


def require_token(x_worker_token: str | None = Header(default=None)) -> None:
    want = os.environ.get("WORKER_TOKEN", "")
    if len(want) < 32 or not x_worker_token or not hmac.compare_digest(x_worker_token, want):
        raise HTTPException(status_code=401, detail="unauthorized")


# Whose portfolio: the web app sends the signed-in person's slug (it checked the login).
Slug = Field(pattern=r"^[a-z0-9-]{1,40}$")


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    slug: str = Slug


class AskStoryIn(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    slug: str = Slug
    kind: str = Field(pattern=r"^(world|company)$")
    ref: str = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9]+$")


class StatementIn(BaseModel):
    """A CAS PDF from the app, base64 (4 MB of PDF is about 5.6 M characters). Never logged."""

    password: str = Field(min_length=1, max_length=64, repr=False)
    pdf_b64: str = Field(min_length=8, max_length=5_600_000, repr=False)
    slug: str = Slug


class GmailSyncIn(BaseModel):
    slug: str = Slug


class KiteIn(BaseModel):
    request_token: str = Field(pattern=r"^[A-Za-z0-9]{8,64}$")
    slug: str = Slug


class RefreshIn(BaseModel):
    trigger: str = Field(default="schedule", pattern=r"^(schedule|open|manual)$")


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/ask", dependencies=[Depends(require_token)])
def ask(body: AskIn) -> dict:
    from .cli import ask_json

    return ask_json(body.question, body.slug)


@app.post("/ask-story", dependencies=[Depends(require_token)])
def ask_story(body: AskStoryIn) -> dict:
    from .cli import ask_story_json

    return ask_story_json(body.kind, body.ref, body.question, body.slug)


@app.post("/ask-story/stream", dependencies=[Depends(require_token)])
def ask_story_stream(body: AskStoryIn) -> StreamingResponse:
    """The same answer, with one JSON line per step as it happens, so the page can show
    progress. The work runs in a thread; its steps come back through a queue."""
    from .cli import ask_story_json

    steps: queue.Queue[dict | None] = queue.Queue()

    def work() -> None:
        try:
            steps.put({"step": "done", "result": ask_story_json(body.kind, body.ref, body.question, body.slug, progress=steps.put)})
        except Exception as e:
            log.exception("ask-story failed")
            steps.put({"step": "error", "error": f"{type(e).__name__}"})
        finally:
            steps.put(None)

    threading.Thread(target=work, daemon=True).start()

    def lines():
        while (event := steps.get()) is not None:
            yield json.dumps(event, ensure_ascii=False) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@app.post("/import-statement", dependencies=[Depends(require_token)])
def import_statement_route(body: StatementIn) -> dict:
    """Read the statement in memory, keep only the PII-free summary, reload the portfolio."""
    import base64
    import binascii

    from .cli import import_statement

    try:
        pdf = base64.b64decode(body.pdf_b64, validate=True)
    except (binascii.Error, ValueError):
        return {"ok": False, "error": "That upload didn't make sense."}
    if not _refresh_lock.acquire(blocking=False):  # never alongside a refresh: both rebuild the portfolio
        return {"ok": False, "error": "The daily refresh is running. Try again in a few minutes."}
    try:
        return import_statement(pdf, body.password, body.slug)
    finally:
        _refresh_lock.release()


@app.post("/gmail-sync", dependencies=[Depends(require_token)])
def gmail_sync_route(body: GmailSyncIn) -> dict:
    """Check one person's statement emails now (right after they connect, or "Check now")."""
    from .gmail_sync import sync
    from .sealed import NoKey

    if not _refresh_lock.acquire(blocking=False):  # the daily refresh checks everyone's anyway
        return {"ok": False, "error": "The daily refresh is running. Try again in a few minutes."}
    try:
        return sync(body.slug)
    except NoKey:
        return {"ok": False, "error": "Email updates aren't set up on the server yet."}
    finally:
        _refresh_lock.release()


@app.post("/kite-sync", dependencies=[Depends(require_token)])
def kite(body: KiteIn) -> dict:
    from .cli import kite_sync

    return kite_sync(body.request_token, body.slug)


@app.post("/refresh", dependencies=[Depends(require_token)])
def refresh(body: RefreshIn | None = None) -> dict:
    """Starts the daily refresh in the background and answers at once."""
    from .service import refresh as run

    trigger = body.trigger if body else "schedule"
    if not _refresh_lock.acquire(blocking=False):
        return {"started": False, "running": True}

    def go() -> None:
        try:
            run(trigger, log=log.info)
        except Exception:
            log.exception("refresh failed")
        finally:
            _refresh_lock.release()

    threading.Thread(target=go, daemon=True).start()
    return {"started": True, "running": True}


@app.get("/refresh", dependencies=[Depends(require_token)])
def refresh_status() -> dict:
    from .db import connect
    from .service import last_run

    with connect() as conn:
        return {"running": _refresh_lock.locked(), "last": last_run(conn)}


def warm_up() -> None:
    """Load the embedding model once at start, so the first question isn't slow."""
    try:
        from .rag import embed_query

        embed_query("warm up")
        log.info("embedding model ready")
    except Exception:
        log.exception("warm-up failed")


def serve(host: str, port: int) -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    if len(os.environ.get("WORKER_TOKEN", "")) < 32:
        log.warning("WORKER_TOKEN is missing or shorter than 32 characters: every call will be refused")
    threading.Thread(target=warm_up, daemon=True).start()
    uvicorn.run(app, host=host, port=port, log_level="info", access_log=False)
