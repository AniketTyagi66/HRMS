from app.rag.chunker import chunk_text
from app.rag.retriever import tokenize


def test_chunker_keeps_headings_and_bounds_size():
    text = "# Leave\n\n" + ("Casual leave is twelve days. " * 80) + "\n\n## Sick\n\nSick leave is ten days."
    chunks = chunk_text(text, size=400, overlap=60)
    assert all(len(c.text) <= 460 for c in chunks)
    assert chunks[0].heading == "Leave" and chunks[-1].heading == "Sick"


def test_tokenize_stems_and_drops_stopwords():
    assert tokenize("What are the leaves policies?") == ["leav", "policy"]
