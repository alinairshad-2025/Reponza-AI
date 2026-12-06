"""A small "not too many times per hour" counter, kept in memory."""
import time

_hits: dict[str, list[float]] = {}


def too_many(key: str, limit: int, window_sec: int = 3600) -> bool:
    """Count one more use of `key`. True when it already happened `limit` times inside the window (not counted then)."""
    now = time.time()
    recent = [t for t in _hits.get(key, []) if now - t < window_sec]
    if len(recent) >= limit:
        _hits[key] = recent
        return True
    _hits[key] = recent + [now]
    return False
