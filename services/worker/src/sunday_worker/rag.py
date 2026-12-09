"""Retrieval for "Ask anything": ingest documents, embed passages locally, search.

Embeddings: BAAI/bge-small-en-v1.5 (384 dims) via fastembed, on the laptop CPU. Free,
private, no API. Search modes (compared by `sunday eval-retrieval`):
  vector   cosine similarity in pgvector (HNSW index)
  keyword  Postgres full-text search (websearch syntax, ts_rank_cd)
  hybrid   both, merged by reciprocal rank fusion (RRF, k=60)
  rerank   hybrid's top 10, re-scored by a small local cross-encoder (MiniLM, ~80 MB)
"""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

from .chunking import STRATEGIES

MODEL_NAME = "BAAI/bge-small-en-v1.5"
# Local models (gitignored). The cloud image downloads them at build time into the same place.
CACHE_DIR = Path(os.environ.get("SUNDAY_MODEL_CACHE") or Path(__file__).resolve().parents[2] / ".cache" / "fastembed")
RRF_K = 60
CANDIDATES = 30

RERANK_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2"
RERANK_POOL = 10

_model = None
_reranker = None


def _cross_encoder():
    global _reranker
    if _reranker is None:
        from fastembed.rerank.cross_encoder import TextCrossEncoder

        _reranker = TextCrossEncoder(RERANK_MODEL, cache_dir=str(CACHE_DIR))
    return _reranker


def rerank_scores(query: str, passages: list[str]) -> list[float]:
    """Cross-encoder relevance: reads query and passage together, unlike embeddings."""
    return [float(s) for s in _cross_encoder().rerank(query, passages)]


def _embedder():
    global _model
    if _model is None:
        from fastembed import TextEmbedding

        _model = TextEmbedding(MODEL_NAME, cache_dir=str(CACHE_DIR))
    return _model


def embed_passages(texts: list[str]) -> list[list[float]]:
    return [v.tolist() for v in _embedder().passage_embed(texts)]


def embed_query(text: str) -> list[float]:
    return next(iter(_embedder().query_embed(text))).tolist()


def _vec(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"


# ---------------------------------------------------------------- ingest


def ingest(conn, *, kind: str, title: str, body: str, company_isin: str | None = None,
           source_url: str | None = None, published_at=None, period: str | None = None) -> int | None:
    """Store a document and its chunks (both strategies, embedded). Returns the new
    document id, or None if this exact text was ingested before."""
    body = body.strip()
    if not body:
        return None
    digest = hashlib.sha256(body.encode("utf-8")).hexdigest()
    cur = conn.cursor()
    cur.execute("SELECT id FROM documents WHERE content_hash = %s", (digest,))
    if cur.fetchone():
        return None
    with conn.transaction():
        cur.execute(
            """
            INSERT INTO documents (kind, company_isin, title, source_url, published_at, period, content_hash, body)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
            """,
            (kind, company_isin, title, source_url, published_at, period, digest, body),
        )
        doc_id = cur.fetchone()[0]
        for strategy, fn in STRATEGIES.items():
            chunks = fn(body)
            if not chunks:
                continue
            # The heading goes into the embedded text too: "Business segments: The bank earns..."
            vectors = embed_passages([f"{title}. {c.heading + ': ' if c.heading else ''}{c.text}" for c in chunks])
            cur.executemany(
                """
                INSERT INTO chunks (document_id, strategy, ord, heading, text, tokens, embedding)
                VALUES (%s, %s, %s, %s, %s, %s, %s::vector)
                """,
                [(doc_id, strategy, c.ord, c.heading, c.text, c.tokens, _vec(v))
                 for c, v in zip(chunks, vectors, strict=True)],
            )
    return doc_id


# ---------------------------------------------------------------- search


@dataclass
class Hit:
    chunk_id: int
    document_id: int
    title: str
    kind: str
    company_isin: str | None
    source_url: str | None
    heading: str | None
    text: str
    score: float


def _filters(strategy: str, isins: list[str] | None, doc_ids: list[int] | None = None) -> tuple[str, list]:
    where = "c.strategy = %s"
    params: list = [strategy]
    if isins:
        where += " AND d.company_isin = ANY(%s)"
        params.append(isins)
    if doc_ids:
        where += " AND d.id = ANY(%s)"
        params.append(doc_ids)
    return where, params


def _vector_ids(cur, query: str, strategy: str, isins, n: int, doc_ids=None) -> list[int]:
    where, params = _filters(strategy, isins, doc_ids)
    q = _vec(embed_query(query))
    cur.execute("SET LOCAL hnsw.ef_search = 100")
    cur.execute("SET LOCAL hnsw.iterative_scan = relaxed_order")  # keep results when filtering
    cur.execute(
        f"SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE {where} "
        f"ORDER BY c.embedding <=> %s::vector LIMIT %s",
        [*params, q, n],
    )
    return [r[0] for r in cur.fetchall()]


def _keyword_ids(cur, query: str, strategy: str, isins, n: int, doc_ids=None) -> list[int]:
    where, params = _filters(strategy, isins, doc_ids)
    cur.execute("SELECT array_agg(lexeme) FROM unnest(to_tsvector('english', %s))", (query,))
    lexemes = cur.fetchone()[0] or []
    if not lexemes:
        return []
    # Passages containing ALL the question's words first, then ANY of them to fill up.
    # OR alone let long passages repeating "HDFC Bank" outrank a short headline that
    # matched every word. Ranks normalised by length (flag 2) for the same reason.
    out: list[int] = []
    for op in (" & ", " | "):
        cur.execute(
            f"SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id, "
            f"to_tsquery('english', %s) q WHERE {where} AND c.tsv @@ q "
            f"ORDER BY ts_rank_cd(c.tsv, q, 2) DESC LIMIT %s",
            [op.join(lexemes), *params, n],
        )
        out += [r[0] for r in cur.fetchall() if r[0] not in out]
        if len(out) >= n:
            break
    return out[:n]


def rrf(*rankings: list[int], k: int = RRF_K) -> list[tuple[int, float]]:
    """Reciprocal rank fusion: an item's score is the sum of 1/(k + rank) across lists."""
    scores: dict[int, float] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, 1):
            scores[item] = scores.get(item, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda kv: -kv[1])


def search(conn, query: str, *, mode: str = "hybrid", strategy: str = "structure", k: int = 8,
           company_isins: list[str] | None = None, document_ids: list[int] | None = None) -> list[Hit]:
    with conn.transaction():
        cur = conn.cursor()
        if mode == "vector":
            ranked = [(i, 1.0 / (RRF_K + r))
                      for r, i in enumerate(_vector_ids(cur, query, strategy, company_isins, k, document_ids), 1)]
        elif mode == "keyword":
            ranked = [(i, 1.0 / (RRF_K + r))
                      for r, i in enumerate(_keyword_ids(cur, query, strategy, company_isins, k, document_ids), 1)]
        else:
            ranked = rrf(_vector_ids(cur, query, strategy, company_isins, CANDIDATES, document_ids),
                         _keyword_ids(cur, query, strategy, company_isins, CANDIDATES, document_ids))
        ranked = ranked[: RERANK_POOL if mode == "rerank" else k]
        if not ranked:
            return []
        ids = [i for i, _ in ranked]
        cur.execute(
            """
            SELECT c.id, d.id, d.title, d.kind, d.company_isin, d.source_url, c.heading, c.text
            FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.id = ANY(%s)
            """,
            (ids,),
        )
        rows = {r[0]: r for r in cur.fetchall()}
    hits = [Hit(*rows[i][:8], score=s) for i, s in ranked if i in rows]
    if mode == "rerank" and hits:
        scores = rerank_scores(query, [f"{h.title}. {h.heading + ': ' if h.heading else ''}{h.text}" for h in hits])
        for h, s in zip(hits, scores, strict=True):
            h.score = s
        hits = sorted(hits, key=lambda h: h.score, reverse=True)[:k]
    return hits
