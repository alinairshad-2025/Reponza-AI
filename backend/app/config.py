import os
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env (so GEMINI_API_KEY etc. are available)
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

DATA_DIR = Path(os.getenv("DATA_DIR", "./data")).resolve()
try:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    # Some hosts only let an app write to the temporary folder.
    import tempfile
    DATA_DIR = Path(tempfile.gettempdir()) / "reponza"
    DATA_DIR.mkdir(parents=True, exist_ok=True)
PROJECTS_DIR = DATA_DIR / "projects"
MAX_ZIP_BYTES = int(os.getenv("MAX_ZIP_MB", "50")) * 1024 * 1024
MAX_FILES = int(os.getenv("MAX_FILES", "5000"))
MAX_VIEW_BYTES = int(os.getenv("MAX_VIEW_KB", "512")) * 1024
CLONE_TIMEOUT_SEC = int(os.getenv("CLONE_TIMEOUT_SEC", "120"))
def parse_origins(value: str) -> list[str]:
    """FRONTEND_ORIGIN may hold several web addresses separated by commas (e.g. your site and a preview site)."""
    return [o.strip().rstrip("/") for o in (value or "").split(",") if o.strip()] or ["http://localhost:5173"]


FRONTEND_ORIGINS = parse_origins(os.getenv("FRONTEND_ORIGIN", "http://localhost:5173"))
FRONTEND_ORIGIN = FRONTEND_ORIGINS[0]   # the one used in links we send (password reset)

# --- LLM (Gemini) ---
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_CHAT_MODEL = os.getenv("GEMINI_CHAT_MODEL", "gemini-3.8-flash")
GEMINI_EMBED_MODEL = os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-001")
EMBED_DIM = int(os.getenv("EMBED_DIM", "768"))
EMBED_BATCH = int(os.getenv("EMBED_BATCH", "32"))
GEMINI_TIMEOUT_SEC = int(os.getenv("GEMINI_TIMEOUT_SEC", "60"))
# Lower thinking = faster answers. Options: minimal, low, medium, high. Empty = model default.
GEMINI_THINKING_LEVEL = os.getenv("GEMINI_THINKING_LEVEL", "low").strip().lower()

# --- Chunking / retrieval ---
MAX_CHUNKS = int(os.getenv("MAX_CHUNKS", "300"))   # cap to protect free-tier quota
CHUNK_LINES = 40
CHUNK_OVERLAP = 5
CHUNK_MAX_CHARS = 2000
TOP_K = int(os.getenv("TOP_K", "8"))
MAX_QUESTION_CHARS = 1000

# --- Practice and Debug (sandbox) ---
SANDBOX_IMAGE = os.getenv("SANDBOX_IMAGE", "python:3.12-slim")
SANDBOX_TIME_LIMIT_SEC = int(os.getenv("SANDBOX_TIME_LIMIT_SEC", "10"))
SANDBOX_MEMORY_MB = int(os.getenv("SANDBOX_MEMORY_MB", "256"))
SANDBOX_MAX_OUTPUT_KB = int(os.getenv("SANDBOX_MAX_OUTPUT_KB", "64"))
SANDBOX_MAX_CODE_KB = int(os.getenv("SANDBOX_MAX_CODE_KB", "20"))
SANDBOX_MAX_STDIN_KB = int(os.getenv("SANDBOX_MAX_STDIN_KB", "8"))
SANDBOX_MAX_CONCURRENT = int(os.getenv("SANDBOX_MAX_CONCURRENT", "2"))
RUNS_PER_MINUTE = int(os.getenv("RUNS_PER_MINUTE", "20"))

PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

# --- Accounts (sign up / sign in) ---
# Used to sign login tokens. If empty, a random one is created once and kept in DATA_DIR/.auth_secret.
AUTH_SECRET = os.getenv("AUTH_SECRET", "").strip()
TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "7"))
LOGIN_ATTEMPTS = int(os.getenv("LOGIN_ATTEMPTS", "8"))        # wrong passwords allowed ...
LOGIN_WINDOW_SEC = int(os.getenv("LOGIN_WINDOW_SEC", "300"))  # ... per email + address in this many seconds

# --- Google sign-in: the "Client ID" of an OAuth client made in Google Cloud Console (see README) ---
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()

# --- Forgot password: how the reset link is emailed. With SMTP_HOST empty, the link is printed in the backend terminal instead. ---
RESET_MINUTES = int(os.getenv("RESET_MINUTES", "30"))
RESET_REQUESTS = int(os.getenv("RESET_REQUESTS", "5"))        # reset emails allowed per address in the window above
SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "").strip() or SMTP_USER

# --- Safety checks on every imported project (link check, isolated download, file scan) ---
MAX_REPO_MB = int(os.getenv("MAX_REPO_MB", "150"))              # size of a project once downloaded / unpacked
MAX_REPO_FILES = int(os.getenv("MAX_REPO_FILES", "20000"))
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "").strip()            # optional: more GitHub API calls per hour for the "does it exist" check
# Where the download runs: "auto" = in a throw-away Docker box when Docker is ready (else a hardened local download),
# "always" = refuse to download without the box, "never" = hardened local download only.
FETCH_IN_SANDBOX = os.getenv("FETCH_IN_SANDBOX", "auto").strip().lower()
FETCH_IMAGE = os.getenv("FETCH_IMAGE", "alpine/git:latest")
ANTIVIRUS = os.getenv("ANTIVIRUS", "auto").strip().lower()      # "auto" = use ClamAV when it is installed, "off" = never
PROJECTS_PER_HOUR = int(os.getenv("PROJECTS_PER_HOUR", "20"))   # new projects one person may open per hour

# --- Hosting ---
# Set to false on a site that has no Docker (most free hosts): Practice and Debug then explains why it is off.
PRACTICE_ENABLED = os.getenv("PRACTICE_ENABLED", "true").strip().lower() not in ("false", "0", "no", "off")

# --- Where accounts are kept ---
# Empty = a SQLite file in DATA_DIR (fine on your own computer). On a free host the disk is wiped on every restart, so
# put a free PostgreSQL database address here instead (e.g. from Neon): postgresql://user:password@host/dbname?sslmode=require
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()

# How a GitHub repository is downloaded when the Docker box is not used: "auto" = `git clone` if git is installed,
# otherwise GitHub's zip download; "git" or "zip" forces one of them. (Some hosts have no git installed.)
FETCH_METHOD = os.getenv("FETCH_METHOD", "auto").strip().lower()
# true when the app sits behind a host's proxy (Render, FastAPI Cloud ...): use the visitor's real address for rate limits.
TRUST_PROXY = os.getenv("TRUST_PROXY", "false").strip().lower() in ("true", "1", "yes", "on")

# How many embedding batches may be in flight at once while indexing. 1 = one after another (the default).
# 2-3 can speed up indexing when Gemini answers slowly; it stays inside the same quota, so it does not help if you hit 429.
EMBED_WORKERS = max(1, int(os.getenv("EMBED_WORKERS", "1")))

# --- Staying inside Gemini's embedding quota while indexing ---
# Free keys allow only so many texts / tokens per minute. Indexing waits between batches so the limit is not hit.
# These are cautious defaults: look up the real limits of your key (Google AI Studio > Rate limits) and raise them
# if your quota is bigger (0 = no limit).
EMBED_TEXTS_PER_MIN = int(os.getenv("EMBED_TEXTS_PER_MIN", "90"))
EMBED_TOKENS_PER_MIN = int(os.getenv("EMBED_TOKENS_PER_MIN", "20000"))
# Remember the vector of every text we have embedded, so the same code is never sent to Gemini twice.
EMBED_CACHE = os.getenv("EMBED_CACHE", "true").strip().lower() not in ("false", "0", "no", "off")
