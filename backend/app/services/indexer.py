"""Builds the search index for a project (chunk -> embed -> store) and tracks progress."""
import json
import logging
import time
from pathlib import Path, PurePosixPath

import numpy as np

from app import config
from app.services import chunker, ingest, llm, scanner, vectorstore
from app.services.filters import language_of

log = logging.getLogger("reponza.indexer")

DOC_LANGS = {"Markdown", "JSON", "YAML", "TOML", "XML"}
STALE_AFTER_SEC = 15 * 60


class IndexBusy(Exception):
    pass


def _status_path(project_id: str):
    return vectorstore.index_dir(project_id) / "status.json"


def read_status(project_id: str) -> dict:
    p = _status_path(project_id)
    if not p.exists():
        return {"state": "not_indexed"}
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"state": "not_indexed"}


def _write_status(project_id: str, **fields) -> dict:
    status = read_status(project_id)
    status.update(fields)
    _status_path(project_id).write_text(json.dumps(status), encoding="utf-8")
    return status


def mark_started(project_id: str) -> None:
    """Called by the API before the background job starts (so double-clicks are rejected)."""
    st = read_status(project_id)
    if st.get("state") == "indexing" and time.time() - st.get("started_at", 0) < STALE_AFTER_SEC:
        raise IndexBusy()
    _write_status(
        project_id, state="indexing", done=0, total=0, error=None,
        truncated=False, chunk_count=0, started_at=time.time(),
    )


def _priority(path: str) -> int:
    """0 = source code and READMEs (indexed first), 1 = other docs/config."""
    if PurePosixPath(path).name.lower().startswith("readme"):
        return 0
    lang = language_of(Path(path))
    return 1 if (lang is None or lang in DOC_LANGS) else 0


def collect_chunks(repo) -> tuple[list[chunker.Chunk], bool]:
    """Chunk source files (code first, docs/config after) up to MAX_CHUNKS."""
    files = sorted(
        scanner.iter_source_files(repo),
        key=lambda f: (_priority(f.relative_to(repo).as_posix()), f.relative_to(repo).as_posix()),
    )
    chunks: list[chunker.Chunk] = []
    truncated = False
    for f in files:
        if f.stat().st_size > config.MAX_VIEW_BYTES:
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        for c in chunker.chunk_text(f.relative_to(repo).as_posix(), text):
            if len(chunks) >= config.MAX_CHUNKS:
                truncated = True
                return chunks, truncated
            chunks.append(c)
    return chunks, truncated


def run_index(project_id: str) -> None:
    """Runs in a background thread. Never raises; problems go into status.json."""
    try:
        repo = ingest.project_repo_path(project_id)
        chunks, truncated = collect_chunks(repo)
        if not chunks:
            _write_status(project_id, state="error", error="No readable source files found to index.")
            return
        _write_status(project_id, total=len(chunks), truncated=truncated)

        client = llm.get_llm()
        parts = []
        for start in range(0, len(chunks), config.EMBED_BATCH):
            batch = chunks[start:start + config.EMBED_BATCH]
            parts.append(client.embed([c.embed_text() for c in batch], "RETRIEVAL_DOCUMENT"))
            _write_status(project_id, done=min(start + config.EMBED_BATCH, len(chunks)))

        vectorstore.save(project_id, chunks, np.vstack(parts))
        _write_status(project_id, state="ready", chunk_count=len(chunks), finished_at=time.time())
    except (llm.LLMError, ingest.IngestError) as e:
        _write_status(project_id, state="error", error=str(e))
    except Exception:  # noqa: BLE001
        log.exception("Indexing failed for %s", project_id)
        _write_status(project_id, state="error", error="Unexpected error while indexing. Check server logs.")
