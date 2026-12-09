"""Company documents (earnings-call transcripts, annual reports) for Ask anything.

The exchanges (NSE/BSE) host these but refuse scripts, so per the fetching rule they come
in by hand: download the PDF in a browser, drop it in data/corpus/inbox/, run
`sunday ingest-docs`. Text is extracted locally with pypdf; the company is recognised
from the filename and first pages with the same alias tagger as news.
"""

from __future__ import annotations

import re
from pathlib import Path

from pypdf import PdfReader

from .news import AliasIndex


def pdf_text(path: Path, max_pages: int = 400) -> str:
    reader = PdfReader(str(path))
    pages = [(p.extract_text() or "") for p in reader.pages[:max_pages]]
    return clean("\n\n".join(pages))


def clean(text: str) -> str:
    """Undo common PDF extraction noise: hyphenated line breaks, page numbers, odd spacing."""
    t = re.sub(r"(\w)-\n(\w)", r"\1\2", text)  # "manage-\nment" -> "management"
    t = re.sub(r"^\s*(Page\s*)?\d+\s*(of\s*\d+)?\s*$", "", t, flags=re.MULTILINE | re.IGNORECASE)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()


def guess_kind(name: str, text: str) -> str:
    s = f"{name} {text[:3000]}".lower()
    if re.search(r"transcript|earnings call|conference call|concall", s):
        return "transcript"
    if re.search(r"annual report|integrated report", s):
        return "annual_report"
    return "filing"


# "Q2 FY27", "Q2FY27", "Q1 FY2026-27" (Indian fiscal years are named after the year they end).
_PERIOD = re.compile(r"(?<![A-Za-z])(Q[1-4])?\s*FY\s*'?(\d{4}|\d{2})(?:\s*-\s*(\d{2}))?(?!\d)", re.IGNORECASE)


def guess_period(name: str, text: str) -> str | None:
    """'Q2 FY27' style label from the filename or the first page, if present."""
    for s in (name.replace("_", " "), text[:2000]):
        m = _PERIOD.search(s)
        if m:
            yy = (m.group(3) or m.group(2))[-2:]
            return f"{m.group(1).upper()} FY{yy}" if m.group(1) else f"FY{yy}"
    return None


def guess_company(index: AliasIndex, name: str, text: str) -> str | None:
    """The most-mentioned company in the filename + first pages."""
    sample = f"{name.replace('_', ' ')}\n{text[:6000]}"
    counts: dict[str, int] = {}
    for rx, isin, _alias in index.patterns:
        n = len(rx.findall(sample))
        if n:
            counts[isin] = counts.get(isin, 0) + n
    return max(counts, key=counts.get) if counts else None
