"""Turn uploaded bytes into plain text."""
import io
import re

from pypdf import PdfReader

SUPPORTED = {".pdf", ".txt", ".md", ".markdown"}


class UnsupportedDocument(ValueError):
    pass


def extract_text(data: bytes, filename: str) -> str:
    name = filename.lower()
    ext = name[name.rfind("."):] if "." in name else ""
    if ext not in SUPPORTED:
        raise UnsupportedDocument("Only PDF, Markdown and plain-text files are supported")

    if ext == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(data))
        except Exception as exc:  # pypdf raises a variety of errors for corrupt files
            raise UnsupportedDocument(f"Could not read PDF: {exc}") from exc
        if reader.is_encrypted:
            raise UnsupportedDocument("Encrypted PDFs aren't supported")
        pages = [(p.extract_text() or "") for p in reader.pages]
        text = "\n\n".join(pages)
    else:
        for enc in ("utf-8", "utf-16", "latin-1"):
            try:
                text = data.decode(enc)
                break
            except UnicodeDecodeError:
                continue

    text = text.replace("\r\n", "\n").replace("\x00", "")
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) < 20:
        raise UnsupportedDocument("No extractable text found (scanned PDFs need OCR first)")
    return text
