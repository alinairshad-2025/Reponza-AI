"""Remembers the embedding of every text that was sent to Gemini.

The key is a hash of (model, size, text), so the same code gives the same key whoever imports it. Importing the
same repository again, or pressing "Try again" after a quota error, then needs no new Gemini calls for what is already known."""
import hashlib

import numpy as np

from app import config, db


def key(text: str) -> str:
    return hashlib.sha256(f"{config.GEMINI_EMBED_MODEL}|{config.EMBED_DIM}|{text}".encode()).hexdigest()


def get_many(keys: list[str]) -> dict[str, np.ndarray]:
    if not config.EMBED_CACHE or not keys:
        return {}
    found: dict[str, np.ndarray] = {}
    with db.connect() as conn:
        for i in range(0, len(keys), 200):                      # stay well under the databases' limits on parameters
            part = keys[i:i + 200]
            marks = ",".join("?" * len(part))
            for row in conn.execute(f"SELECT key, vec FROM embed_cache WHERE key IN ({marks})", tuple(part)):
                vec = np.frombuffer(bytes(row["vec"]), dtype=np.float32)
                if vec.shape[0] == config.EMBED_DIM:
                    found[row["key"]] = vec
    return found


def put_many(items: list[tuple[str, np.ndarray]]) -> None:
    if not config.EMBED_CACHE or not items:
        return
    with db.connect() as conn:
        for k, vec in items:
            conn.execute(
                "INSERT INTO embed_cache (key, vec) VALUES (?, ?) ON CONFLICT (key) DO NOTHING",
                (k, np.asarray(vec, dtype=np.float32).tobytes()),
            )
