"""Builds the search index for a project (chunk -> embed -> store) and tracks progress."""
import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

import numpy as np

from app import config
from app.services import embedcache, chunker, ingest, llm, scanner, vectorstore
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


_status_lock = threading.Lock()


def _write_status(project_id: str, **fields) -> dict:
    """Read-change-write of status.json. The lock keeps threads from overwriting each other, and the file is
    replaced in one step so that a page asking for the status never sees a half-written file."""
    with _status_lock:
        status = read_status(project_id)
        status.update(fields)
        path = _status_path(project_id)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(status), encoding="utf-8")
        os.replace(tmp, path)
        return status


def mark_started(project_id: str) -> None:
    """Called by the API before the background job starts (so double-clicks are rejected)."""
    st = read_status(project_id)
    if st.get("state") == "indexing" and time.time() - st.get("started_at", 0) < STALE_AFTER_SEC:
        raise IndexBusy()
    _write_status(
        project_id, state="indexing", done=0, total=0, error=None,
        truncated=False, chunk_count=0, partial=False, partial_reason=None, started_at=time.time(),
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


def _save_partial(project_id: str, chunks, vectors: dict, truncated: bool, reason: str) -> None:
    """The quota ran out half way: keep what we have so the project can already answer questions."""
    have = sorted(vectors)
    vectorstore.save(project_id, [chunks[i] for i in have], np.vstack([vectors[i] for i in have]))
    _write_status(project_id, state="ready", partial=True, partial_reason=reason, chunk_count=len(have),
                  total=len(chunks), done=len(have), truncated=truncated, finished_at=time.time())
    log.warning("Indexed only part of %s: %d of %d chunks (%s)", project_id[:8], len(have), len(chunks), reason)


def run_index(project_id: str) -> None:
    """Runs in a background thread. Never raises; problems go into status.json."""
    chunks: list = []
    truncated = False
    vectors: dict[int, np.ndarray] = {}
    try:
        t0 = time.monotonic()
        repo = ingest.project_repo_path(project_id)
        chunks, truncated = collect_chunks(repo)
        t_collect = time.monotonic() - t0
        if not chunks:
            _write_status(project_id, state="error", error="No readable source files found to index.")
            return
        _write_status(project_id, total=len(chunks), truncated=truncated)

        # Texts we already have a vector for (same code indexed before, or an earlier try that stopped half way)
        # are not sent to Gemini again.
        texts = [c.embed_text() for c in chunks]
        keys = [embedcache.key(t) for t in texts]
        known = embedcache.get_many(keys)
        for i, k in enumerate(keys):
            if k in known:
                vectors[i] = known[k]
        todo = [i for i in range(len(chunks)) if i not in vectors]
        done = len(vectors)
        _write_status(project_id, done=done)

        client = llm.get_llm() if todo else None
        batches = [todo[s:s + config.EMBED_BATCH] for s in range(0, len(todo), config.EMBED_BATCH)]

        def embed_batch(idx):
            nonlocal done
            new = client.embed([texts[i] for i in idx], "RETRIEVAL_DOCUMENT")
            embedcache.put_many([(keys[i], new[n]) for n, i in enumerate(idx)])   # saved at once, even if a later batch fails
            with _status_lock:
                for n, i in enumerate(idx):
                    vectors[i] = new[n]
                done += len(idx)                    # progress for the "Indexing 32%" chip
                finished = done
            _write_status(project_id, done=min(finished, len(chunks)))

        t1 = time.monotonic()
        if config.EMBED_WORKERS > 1 and len(batches) > 1:
            with ThreadPoolExecutor(max_workers=config.EMBED_WORKERS) as pool:
                list(pool.map(embed_batch, batches))
        else:
            for b in batches:
                embed_batch(b)
        t_embed = time.monotonic() - t1

        vectorstore.save(project_id, chunks, np.vstack([vectors[i] for i in range(len(chunks))]))
        _write_status(project_id, state="ready", partial=False, partial_reason=None,
                      chunk_count=len(chunks), finished_at=time.time())
        log.info("Indexed %s: %d chunks (%d already known, %d sent to Gemini in %d batches, %d at once). "
                 "Reading files %.1fs, Gemini embeddings %.1fs, total %.1fs",
                 project_id[:8], len(chunks), len(chunks) - len(todo), len(todo), len(batches), config.EMBED_WORKERS,
                 t_collect, t_embed, time.monotonic() - t0)
    except llm.LLMError as e:
        if vectors:                                  # some of it worked: usable now, the rest can be added later
            _save_partial(project_id, chunks, vectors, truncated, str(e))
        else:
            _write_status(project_id, state="error", error=str(e))
    except ingest.IngestError as e:
        _write_status(project_id, state="error", error=str(e))
    except Exception:  # noqa: BLE001
        log.exception("Indexing failed for %s", project_id)
        _write_status(project_id, state="error", error="Unexpected error while indexing. Check server logs.")
