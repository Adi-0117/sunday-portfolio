"""Split documents into passages for retrieval. Two strategies, compared by the eval:

  fixed      ~180-word windows with 40 words of overlap, blind to structure (the common
             default)
  structure  passages follow headings and paragraphs: never straddle two sections, merge
             short paragraphs, split long ones at sentence ends

Token counts are estimated as words × 1.3, which is close enough for budgeting.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

FIXED_WORDS = 180
FIXED_OVERLAP = 40
STRUCT_MAX_WORDS = 220
STRUCT_MIN_WORDS = 40


@dataclass
class Chunk:
    ord: int
    text: str
    heading: str | None

    @property
    def tokens(self) -> int:
        return int(len(self.text.split()) * 1.3) + 1


def chunk_fixed(text: str) -> list[Chunk]:
    words = text.split()
    if not words:
        return []
    out, step, i = [], FIXED_WORDS - FIXED_OVERLAP, 0
    while i < len(words):
        out.append(Chunk(len(out), " ".join(words[i:i + FIXED_WORDS]), None))
        if i + FIXED_WORDS >= len(words):
            break
        i += step
    return out


_HEADING = re.compile(r"^[A-Z0-9][^.!?:;]{1,80}$")


def _is_heading(line: str) -> bool:
    """Short title-like line without sentence punctuation ('History', 'Business segments')."""
    return bool(_HEADING.match(line)) and len(line.split()) <= 8


def _sentences(p: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+", p) if s]


def chunk_structure(text: str) -> list[Chunk]:
    blocks = [b.strip() for b in re.split(r"\n\s*\n|\n(?=[A-Z][^\n]{1,80}\n)", text) if b.strip()]
    out: list[Chunk] = []
    heading: str | None = None
    buf: list[str] = []

    def flush():
        nonlocal buf
        if buf:
            out.append(Chunk(len(out), " ".join(buf).strip(), heading))
            buf = []

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if lines and _is_heading(lines[0]):
            flush()
            heading = lines[0]
            lines = lines[1:]
        for para in lines:
            words = len(para.split())
            if words > STRUCT_MAX_WORDS:  # long paragraph: split at sentence ends
                flush()
                cur: list[str] = []
                for s in _sentences(para):
                    if cur and len(" ".join(cur + [s]).split()) > STRUCT_MAX_WORDS:
                        out.append(Chunk(len(out), " ".join(cur), heading))
                        cur = []
                    cur.append(s)
                if cur:
                    buf = cur
                continue
            if len(" ".join(buf + [para]).split()) > STRUCT_MAX_WORDS:
                flush()
            buf.append(para)
            if len(" ".join(buf).split()) >= STRUCT_MIN_WORDS and words >= STRUCT_MIN_WORDS:
                flush()
    flush()
    return out


STRATEGIES = {"fixed": chunk_fixed, "structure": chunk_structure}
