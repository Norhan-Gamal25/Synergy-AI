"""
Lecture retrieval (RAG) for the Synergy AI agent pipeline.

Primary path  — ChromaDB PersistentClient (embedded, zero external
                services): professor PDFs are chunked on upload
                (assignments.models.LectureMaterial._extract) and upserted
                here with assignment-scoped metadata. Queries use Chroma's
                semantic embedding search with a metadata filter so a
                student's question only ever retrieves THEIR course's
                material.

Fallback path — deterministic lexical scoring over the same chunks in
                Postgres/SQLite. Keeps tutoring functional if the vector
                store is unavailable (cold container, corrupted index,
                missing model download) — the demo never hard-fails.

Both paths return identically formatted excerpts; swapping strategies is
invisible to callers.
"""

from __future__ import annotations

import threading
from collections import OrderedDict

from django.conf import settings

from assignments.models import Assignment, LectureChunk

_MAX_EXCERPTS = 3
_MAX_CHARS_PER_EXCERPT = 700

_lock = threading.Lock()
_chroma_client = None          # lazily initialised PersistentClient
_collection_cache: "OrderedDict[str, object]" = OrderedDict()
_COLLECTION_NAME = "lecture_chunks"


# ── Chroma plumbing ──────────────────────────────────────────────────────────

def _get_collection():
    """
    Return the lecture_chunks collection, creating it on first use.
    Returns None when chromadb is unusable (not installed, store error).
    Thread-safe; caches one client + collection for process lifetime.
    """
    global _chroma_client
    with _lock:
        try:
            if _chroma_client is None:
                import chromadb  # imported lazily — heavy dependency

                _chroma_client = chromadb.PersistentClient(path=settings.CHROMA_DIR)
            if _COLLECTION_NAME not in _collection_cache:
                _collection_cache[_COLLECTION_NAME] = (
                    _chroma_client.get_or_create_collection(_COLLECTION_NAME)
                )
            # Refresh cache position (LRU-ish bookkeeping)
            _collection_cache.move_to_end(_COLLECTION_NAME)
            return _collection_cache[_COLLECTION_NAME]
        except Exception:  # noqa: BLE001 — fallback path handles everything
            return None


def upsert_chunks_to_chroma(assignment_id: str, material_title: str,
                            chunk_ids: list[str], contents: list[str]) -> bool:
    """
    Index extracted chunks into ChromaDB. Called after LectureMaterial save.
    Returns True on success; False triggers nothing — lexical fallback covers.
    """
    collection = _get_collection()
    if collection is None or not chunk_ids:
        return False
    try:
        collection.upsert(
            ids=chunk_ids,
            documents=contents,
            metadatas=[
                {
                    "assignment_id": str(assignment_id),
                    "material_title": material_title[:200],
                }
            ] * len(chunk_ids),
        )
        return True
    except Exception:  # noqa: BLE001
        return False


# ── Lexical fallback scoring ────────────────────────────────────────────────

_STOPWORDS = frozenset(
    "the a an and or of to in on for is are was were be been it its this that "
    "with as at by from i you he she we they my your our their do does did "
    "how what why when where which who can could should would will not no "
    "yes me my help please about into over under again then than so such".split()
)


def _tokens(text: str) -> set[str]:
    out = set()
    word: list[str] = []
    for ch in text.lower():
        if ch.isalnum():
            word.append(ch)
        elif word:
            token = "".join(word)
            if len(token) > 2 and token not in _STOPWORDS:
                out.add(token)
            word = []
    if word:
        token = "".join(word)
        if len(token) > 2 and token not in _STOPWORDS:
            out.add(token)
    return out


# ── Public API ───────────────────────────────────────────────────────────────

def retrieve_lecture_context(
    assignment: Assignment | None,
    query: str,
    max_excerpts: int = _MAX_EXCERPTS,
) -> str:
    """
    Return the professor's most relevant lecture excerpts for `query`,
    formatted for the tutor prompt. Empty string when nothing matches
    or no material has been uploaded.
    """
    if assignment is None or not query.strip():
        return ""

    # 1) Semantic retrieval via ChromaDB
    excerpts = _retrieve_via_chroma(assignment, query, max_excerpts)
    if excerpts:
        return excerpts

    # 2) Deterministic lexical fallback over the relational store
    return _retrieve_lexical(assignment, query, max_excerpts)


def _retrieve_via_chroma(
    assignment: Assignment, query: str, max_excerpts: int
) -> str:
    collection = _get_collection()
    if collection is None:
        return ""
    try:
        result = collection.query(
            query_texts=[query],
            n_results=max_excerpts,
            where={"assignment_id": str(assignment.id)},
        )
        documents = (result.get("documents") or [[]])[0]
        metadatas = (result.get("metadatas") or [[]])[0]
        distances = ((result.get("distances") or [[]])[0]) if result.get("distances") else []

        parts: list[str] = []
        for i, doc in enumerate(documents):
            if not doc:
                continue
            title = "Lecture"
            if i < len(metadatas) and metadatas[i]:
                title = metadatas[i].get("material_title", title)
            distance_note = ""
            if i < len(distances):
                distance_note = f" · similarity {max(0.0, round(1.0 - distances[i], 2))}"
            parts.append(f"[{title}]{distance_note}\n{doc[:_MAX_CHARS_PER_EXCERPT]}")

        return "\n\n---\n\n".join(parts)
    except Exception:  # noqa: BLE001 — fall through to lexical
        return ""


def _retrieve_lexical(
    assignment: Assignment, query: str, max_excerpts: int
) -> str:
    query_tokens = _tokens(query)
    if not query_tokens:
        return ""

    scored: list[tuple[int, int, str, str]] = []  # (score, -index, title, content)
    chunks = (
        LectureChunk.objects.filter(material__assignment=assignment)
        .select_related("material")
        .only("material__title", "index", "content")
    )
    for chunk in chunks:
        overlap = len(query_tokens & _tokens(chunk.content))
        if overlap > 0:
            # Prefer earlier chunks slightly (lecture order ≈ pedagogy order).
            scored.append((overlap, -chunk.index, chunk.material.title, chunk.content))

    if not scored:
        return ""

    scored.sort(key=lambda t: (-t[0], t[1]))

    parts: list[str] = []
    for score, _neg_idx, title, content in scored[:max_excerpts]:
        parts.append(
            f"[{title}] (relevance {score})\n{content[:_MAX_CHARS_PER_EXCERPT]}"
        )

    return "\n\n---\n\n".join(parts)
