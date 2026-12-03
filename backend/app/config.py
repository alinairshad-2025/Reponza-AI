import os
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env (so GEMINI_API_KEY etc. are available)
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

DATA_DIR = Path(os.getenv("DATA_DIR", "./data")).resolve()
PROJECTS_DIR = DATA_DIR / "projects"
MAX_ZIP_BYTES = int(os.getenv("MAX_ZIP_MB", "50")) * 1024 * 1024
MAX_FILES = int(os.getenv("MAX_FILES", "5000"))
MAX_VIEW_BYTES = int(os.getenv("MAX_VIEW_KB", "512")) * 1024
CLONE_TIMEOUT_SEC = int(os.getenv("CLONE_TIMEOUT_SEC", "120"))
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")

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
