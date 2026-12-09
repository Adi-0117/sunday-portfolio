"""Ask anything: retrieve → answer with citations → check claims.

A workflow, not an agent: code decides what the model sees.
  1. Companies named in the question (alias tagging) narrow the search.
  2. Hybrid search over the indexed documents (structure chunks).
  3. Questions about the user's own money ("my fund", "my portfolio") also get a
     "Your portfolio" document computed from the database. That makes the prompt
     personal, so it goes to Claude only (Adi's rule; Gemini refuses personal data).
  4. Claude answers from the documents with native citations.
  5. The claim checker drops sentences the sources don't support.
"""

from __future__ import annotations

import itertools
import re
import time
from datetime import timedelta

from .llm import Call, generate
from .news import AliasIndex
from .rag import search
from .verify import check_claims

ASK_SYSTEM = """You answer questions from a beginner investor in India about the companies they own and their own portfolio.
- Use ONLY the provided documents. If they don't contain the answer, say so plainly in one sentence and name the kind of document that would (e.g. "the latest quarterly results").
- Plain English, under 150 words, plain text (no Markdown, no bullet lists). Explain any finance term you use in a few words.
- When a "Your portfolio" document is provided, use its numbers exactly; never estimate amounts.
- Never give buy/sell/hold advice, price targets or predictions about prices."""

_PERSONAL = re.compile(
    r"\b(my|mine|me|i own|i hold|i have|i've|portfolio|holdings?|my funds?|my stocks?|my sips?)\b", re.IGNORECASE
)
STRATEGY = "fixed"  # won the retrieval eval: hit@1 81% vs 59% (structure), Dec 2026
K = 6


def is_personal(question: str) -> bool:
    return bool(_PERSONAL.search(question))


def _rupees(x: float) -> str:
    """Indian digit grouping without a locale: 1,93,918."""
    n = round(x)
    s = str(abs(n))
    head, tail = s[:-3], s[-3:]
    while len(head) > 2:
        tail = head[-2:] + "," + tail
        head = head[:-2]
    return ("-" if n < 0 else "") + "Rs " + (head + "," + tail if head else tail)


def portfolio_document(conn, slug: str) -> str:
    """The user's portfolio as plain facts, computed in code (exact numbers, no estimates)."""
    cur = conn.cursor()
    cur.execute(
        """
        SELECT i.kind, i.name, h.value, h.cost, h.price_date, i.growth_isin, i.category, i.plan, h.isin
        FROM holdings h JOIN portfolios p ON p.id = h.portfolio_id JOIN instruments i ON i.isin = h.isin
        WHERE p.slug = %s ORDER BY h.value DESC
        """,
        (slug,),
    )
    rows = cur.fetchall()
    total = sum(r[2] for r in rows)
    lines = [f"Total value: {_rupees(total)}."]
    for kind, name, value, cost, price_date, growth, category, plan, isin in rows:
        series = growth or (isin if kind == "equity" else None)  # funds: growth NAV; stocks: BSE close
        line = f"{'Fund' if kind == 'fund' else 'Stock'}: {name}"
        if plan:
            line += f" ({plan}; {category or 'category unknown'})"
        line += f", worth {_rupees(value)} as of {price_date}"
        if cost:
            line += f", amount invested {_rupees(cost)}"
        if series:
            # Price change over the last 7 and 30 days (AMFI NAVs for funds, BSE closes for stocks).
            cur.execute("SELECT date, nav FROM nav_history WHERE isin = %s ORDER BY date DESC LIMIT 1", (series,))
            latest = cur.fetchone()
            if latest:
                for days in (7, 30):
                    cur.execute(
                        "SELECT nav FROM nav_history WHERE isin = %s AND date <= %s ORDER BY date DESC LIMIT 1",
                        (series, latest[0] - timedelta(days=days)),
                    )
                    old = cur.fetchone()
                    if old and old[0]:
                        line += f"; price change over {days} days to {latest[0]}: {float(latest[1] / old[0] - 1):+.1%}"
        lines.append(line + ".")
    return "\n".join(lines)


# A sentence ends at . ! ? (plus any closing bracket or quote) followed by whitespace and a
# capital or an opening bracket/quote, or at a line break. "Bingo!, Vivek" is not an end.
_SENT_END = re.compile(r"""[.!?]+[)"'\u201d\u2019]*(?=\s+[A-Z(\"\u201c\u2018])|\n+""")


def to_sentences(blocks: list[dict]) -> list[dict]:
    """Claude splits its answer at citation boundaries, often mid-sentence. Rebuild whole
    sentences and give each one the citations of every block it overlaps, so checking
    (and dropping) happens per sentence, never per fragment."""
    text, spans = "", []
    for blk in blocks:
        begin = len(text)
        text += blk["text"]
        spans.append((begin, len(text), blk.get("citations", [])))

    bounds = [0] + [m.end() for m in _SENT_END.finditer(text)] + [len(text)]
    out = []
    for lo, hi in itertools.pairwise(bounds):
        sentence = text[lo:hi].strip(" -*\t\n")
        if not sentence:
            continue
        cites, seen = [], set()
        for s_lo, s_hi, cs in spans:
            if s_lo < hi and lo < s_hi:  # the block overlaps this sentence
                for c in cs:
                    key = (c["doc"], c["cited_text"])
                    if key not in seen:
                        seen.add(key)
                        cites.append(c)
        out.append({"text": sentence, "citations": cites})
    return out


def answer(conn, question: str, slug: str = "me", eval_run: str | None = None) -> dict:
    t0 = time.monotonic()
    cur = conn.cursor()
    cur.execute(
        "SELECT isin, name FROM instruments WHERE kind = 'equity' "
        "UNION SELECT DISTINCT ON (isin) isin, name FROM fund_constituents WHERE asset_type = 'equity' AND name <> ''"
    )
    named = list(AliasIndex.build(dict(cur.fetchall())).tag(question))

    hits = search(conn, question, strategy=STRATEGY, k=K, company_isins=named or None)
    if named and len(hits) < 3:  # too narrow: widen to everything
        hits = search(conn, question, strategy=STRATEGY, k=K)

    personal = is_personal(question)
    docs = [{"title": h.title + (f" › {h.heading}" if h.heading else ""), "text": h.text} for h in hits]
    sources = [{"title": d["title"], "kind": h.kind, "url": h.source_url, "excerpt": h.text[:280]}
               for d, h in zip(docs, hits, strict=True)]
    if personal:
        docs.append({"title": "Your portfolio (computed from your statements)", "text": portfolio_document(conn, slug)})
        sources.append({"title": docs[-1]["title"], "kind": "portfolio", "url": None, "excerpt": ""})

    if not docs:
        return {"blocks": [{"text": "I don't have any documents that cover this yet.", "citations": []}],
                "sources": [], "personal": personal, "dropped": 0, "trace_id": None}

    res = generate(conn, Call(
        feature="ask", system=ASK_SYSTEM, prompt=question, documents=docs,
        send_to_cloud_ok=not personal, contains_personal_data=personal, subject=question[:120],
        eval_run=eval_run,
    ))
    blocks = (res.data or {}).get("blocks", [])
    sents = to_sentences(blocks)

    # Check every substantive sentence against the sources; drop what they don't support.
    source_text = "\n\n".join(f"[{d['title']}]\n{d['text']}" for d in docs)
    claims = [s for s in sents if len(s["text"].split()) >= 4]
    ok = check_claims(conn, source_text, [s["text"] for s in claims],
                      feature="verify_answer", subject=question[:120], contains_personal_data=personal,
                      eval_run=eval_run)
    unsupported = {id(s) for s, v in zip(claims, ok, strict=True) if not v}
    kept = [s for s in sents if id(s) not in unsupported]

    return {
        "blocks": kept,
        "sources": sources,
        "personal": personal,
        "dropped": len(unsupported),
        "checked": len(claims),
        "trace_id": res.trace_id,
        "model": res.model_version,
        "latency_ms": int((time.monotonic() - t0) * 1000),
    }
