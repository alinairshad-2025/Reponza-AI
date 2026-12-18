"""The small database for accounts and for who owns which project.

Two homes, same SQL: a SQLite file in DATA_DIR (the default, nothing to set up) or a PostgreSQL database when
DATABASE_URL is set (needed on free hosts, whose disks are wiped on every restart)."""
import sqlite3
from contextlib import contextmanager

from app import config

DB_PATH = config.DATA_DIR / "reponza.db"
USING_POSTGRES = bool(config.DATABASE_URL)

_SCHEMA_SQLITE = """
CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS security_events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      TEXT NOT NULL,
    user_id TEXT,
    kind    TEXT NOT NULL,
    detail  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_owners (
    project_id TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS embed_cache (
    key TEXT PRIMARY KEY,
    vec BLOB NOT NULL
);
"""

_SCHEMA_POSTGRES = [
    """CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL, google_sub TEXT, pw_changed_at BIGINT NOT NULL DEFAULT 0)""",
    """CREATE TABLE IF NOT EXISTS password_resets (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL, used INTEGER NOT NULL DEFAULT 0)""",
    """CREATE TABLE IF NOT EXISTS security_events (
        id BIGSERIAL PRIMARY KEY, at TEXT NOT NULL, user_id TEXT, kind TEXT NOT NULL, detail TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS project_owners (
        project_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE)""",
    "CREATE TABLE IF NOT EXISTS embed_cache (key TEXT PRIMARY KEY, vec BYTEA NOT NULL)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub) WHERE google_sub IS NOT NULL",
]


class Row(dict):
    """A result row that behaves like sqlite3.Row: row["name"], row[0], and iterating gives the values."""

    def __getitem__(self, key):
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)

    def __iter__(self):
        return iter(self.values())


def _row_factory(cursor):
    if cursor.description is None:
        return lambda values: Row()
    names = [c.name for c in cursor.description]
    return lambda values: Row(zip(names, values))


def to_postgres_sql(sql: str) -> str:
    """The SQL in this project is written with `?` placeholders (SQLite style); PostgreSQL wants `%s`.
    None of our statements contain a literal `?` or `%`."""
    return sql.replace("?", "%s")


class _PostgresConnection:
    """Gives a psycopg connection the same `execute` as sqlite3, so the rest of the code is the same for both."""

    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql, params=()):
        return self._conn.execute(to_postgres_sql(sql), params)


@contextmanager
def connect():
    if USING_POSTGRES:
        import psycopg

        # prepare_threshold=None: also works through the connection pooler that hosted databases put in front.
        conn = psycopg.connect(config.DATABASE_URL, row_factory=_row_factory, prepare_threshold=None, connect_timeout=15)
        try:
            yield _PostgresConnection(conn)
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init() -> None:
    with connect() as conn:
        if USING_POSTGRES:
            for statement in _SCHEMA_POSTGRES:
                conn.execute(statement)
            return
        conn.executescript(_SCHEMA_SQLITE)
        # Columns added after the first version: add them to a database that already exists.
        have = {row["name"] for row in conn.execute("PRAGMA table_info(users)")}
        if "google_sub" not in have:
            conn.execute("ALTER TABLE users ADD COLUMN google_sub TEXT")
        if "pw_changed_at" not in have:
            conn.execute("ALTER TABLE users ADD COLUMN pw_changed_at INTEGER NOT NULL DEFAULT 0")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub) WHERE google_sub IS NOT NULL")
