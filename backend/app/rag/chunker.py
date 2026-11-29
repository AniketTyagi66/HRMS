"""Heading-aware chunking.

Splits a document into sections at Markdown headings (or short ALL-CAPS / numbered
title lines common in PDFs), then packs paragraphs into ~CHUNK_SIZE character
windows with overlap so a passage never loses its section context.
"""
import re
from dataclasses import dataclass

HEADING_MD = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$")
HEADING_NUM = re.compile(r"^\s*(\d+(\.\d+)*\.?)\s+([A-Z][^.!?]{2,80})$")


@dataclass
class Chunk:
    heading: str | None
    text: str


def _is_heading(line: str) -> str | None:
    m = HEADING_MD.match(line)
    if m:
        return m.group(2).strip()
    s = line.strip()
    if HEADING_NUM.match(s):
        return s
    if 3 <= len(s) <= 70 and s.isupper() and not s.endswith((".", ",")) and any(c.isalpha() for c in s):
        return s.title()
    return None


def _sections(text: str) -> list[tuple[str | None, str]]:
    sections: list[tuple[str | None, list[str]]] = [(None, [])]
    for line in text.split("\n"):
        h = _is_heading(line)
        if h:
            sections.append((h, []))
        else:
            sections[-1][1].append(line)
    return [(h, "\n".join(lines).strip()) for h, lines in sections if "\n".join(lines).strip() or h]


def _split_long(paragraph: str, size: int) -> list[str]:
    if len(paragraph) <= size:
        return [paragraph]
    sentences = re.split(r"(?<=[.!?])\s+", paragraph)
    out, cur = [], ""
    for s in sentences:
        if len(cur) + len(s) + 1 > size and cur:
            out.append(cur.strip())
            cur = ""
        while len(s) > size:  # pathological run-on text
            out.append(s[:size])
            s = s[size:]
        cur += " " + s
    if cur.strip():
        out.append(cur.strip())
    return out


def chunk_text(text: str, size: int = 900, overlap: int = 150) -> list[Chunk]:
    chunks: list[Chunk] = []
    for heading, body in _sections(text):
        if not body:
            continue
        paras: list[str] = []
        for p in re.split(r"\n\s*\n", body):
            p = re.sub(r"\s*\n\s*", " ", p).strip()
            if p:
                paras.extend(_split_long(p, size))
        cur = ""
        for p in paras:
            if cur and len(cur) + len(p) + 2 > size:
                chunks.append(Chunk(heading, cur.strip()))
                tail = cur[-overlap:]
                cur = tail[tail.find(" ") + 1 :] if " " in tail else tail
            cur = f"{cur}\n\n{p}" if cur else p
        if cur.strip():
            chunks.append(Chunk(heading, cur.strip()))
    return chunks
