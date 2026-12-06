"""A private record of blocked things (bad links, files that failed the scan). Only the system reads it:
the person who triggered it is just told that the project could not be opened."""
import logging
from datetime import datetime, timezone

from app import db

log = logging.getLogger("reponza.security")


def record(user_id: str | None, kind: str, detail: str) -> None:
    detail = (detail or "")[:300]
    log.warning("blocked (%s) user=%s: %s", kind, user_id, detail)
    try:
        with db.connect() as conn:
            conn.execute(
                "INSERT INTO security_events (at, user_id, kind, detail) VALUES (?, ?, ?, ?)",
                (datetime.now(timezone.utc).isoformat(), user_id, kind, detail),
            )
    except Exception:  # noqa: BLE001 - logging must never break the request
        log.exception("could not store a security event")
