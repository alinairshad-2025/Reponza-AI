"""Tiny per-project vector store (numpy + JSON files).

Kept behind this small interface so it can later be swapped for Postgres + pgvector
without touching the indexer or Q&A code."""
import json

import numpy as np

from app import config
from app.services.chunker import Chunk


def index_dir(project_id: str):
    d = config.PROJECTS_DIR / project_id / "index"
    d.mkdir(parents=True, exist_ok=True)
    return d


def save(project_id: str, chunks: list[Chunk], matrix: np.ndarray) -> None:
    d = index_dir(project_id)
    np.save(d / "embeddings.npy", matrix.astype(np.float32))
    (d / "chunks.json").write_text(
        json.dumps([c.to_dict() for c in chunks]), encoding="utf-8"
    )


def load(project_id: str) -> tuple[list[Chunk], np.ndarray]:
    d = index_dir(project_id)
    chunks = [Chunk.from_dict(x) for x in json.loads((d / "chunks.json").read_text(encoding="utf-8"))]
    matrix = np.load(d / "embeddings.npy")
    return chunks, matrix


def search(chunks: list[Chunk], matrix: np.ndarray, query_vec: np.ndarray, k: int):
    """Return the top-k (chunk, cosine_score) pairs. Vectors are already L2-normalised."""
    scores = matrix @ query_vec
    k = min(k, len(chunks))
    top = np.argsort(-scores)[:k]
    return [(chunks[i], float(scores[i])) for i in top]
