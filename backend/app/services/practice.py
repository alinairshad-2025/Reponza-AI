"""Practice and Debug: validate a run request, run it in the sandbox, analyse it, explain failures."""
import threading
import time
from collections import defaultdict, deque

from app import config
from app.services import explain, llm, run_analysis, sandbox

LANGUAGES = {"python"}
ANSWER_LANGUAGES = {"auto", "English", "Roman Urdu", "Chinese"}


class InvalidRequest(Exception):
    pass


class TooManyRequests(Exception):
    pass


class RateLimiter:
    """At most `per_minute` runs per client in any 60 seconds (SRS REQ-PRA-08)."""

    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self.hits: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def allow(self, key: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        with self.lock:
            q = self.hits[key]
            while q and now - q[0] >= 60:
                q.popleft()
            if len(q) >= self.per_minute:
                return False
            q.append(now)
            if not q:
                self.hits.pop(key, None)
            return True


_limiter = RateLimiter(config.RUNS_PER_MINUTE)
_slots = threading.BoundedSemaphore(config.SANDBOX_MAX_CONCURRENT)
_runner = None


def get_runner():
    global _runner
    if _runner is None:
        _runner = sandbox.DockerSandbox()
    return _runner


def _validate(code: str, language: str, stdin: str, answer_language: str) -> None:
    if language not in LANGUAGES:
        raise InvalidRequest(f"Only Python can be run for now (got “{language}”).")
    if not code.strip():
        raise InvalidRequest("Write some code first, then run it.")
    if len(code.encode("utf-8")) > config.SANDBOX_MAX_CODE_KB * 1024:
        raise InvalidRequest(f"The code is too long (limit {config.SANDBOX_MAX_CODE_KB} KB).")
    if len(stdin.encode("utf-8")) > config.SANDBOX_MAX_STDIN_KB * 1024:
        raise InvalidRequest(f"The input is too long (limit {config.SANDBOX_MAX_STDIN_KB} KB).")
    if answer_language not in ANSWER_LANGUAGES:
        raise InvalidRequest("answer_language must be one of: " + ", ".join(sorted(ANSWER_LANGUAGES)) + ".")


def run_practice(
    code: str, language: str = "python", stdin: str = "", explain_errors: bool = True,
    answer_language: str = "auto", give_solution: bool = False, client: str = "unknown",
) -> dict:
    _validate(code, language, stdin, answer_language)
    if not _limiter.allow(client):
        raise TooManyRequests(f"You can run code at most {config.RUNS_PER_MINUTE} times a minute. Wait a little and try again.")
    if not _slots.acquire(blocking=False):
        raise TooManyRequests("The sandbox is busy with other runs. Try again in a few seconds.")
    try:
        result = get_runner().run(code, stdin)
    finally:
        _slots.release()

    analysis = run_analysis.classify(result)
    stderr = run_analysis.clean_stderr(result.stderr)
    response = {
        "status": "ok" if analysis.category == "none" else "error",
        "category": analysis.category,
        "exit_code": result.exit_code,
        "stdout": result.stdout,
        "stderr": stderr,
        "duration_ms": result.duration_ms,
        "truncated": result.truncated,
        "error": analysis.error,
        "explanation": None,
        "explanation_error": None,
        "limits": {
            "time_seconds": config.SANDBOX_TIME_LIMIT_SEC,
            "memory_mb": config.SANDBOX_MEMORY_MB,
            "max_output_kb": config.SANDBOX_MAX_OUTPUT_KB,
        },
    }
    if analysis.category != "none" and explain_errors:
        language_name = "English" if answer_language == "auto" else answer_language
        try:
            response["explanation"] = explain.explain_error(code, stderr, analysis, language_name, give_solution)
        except llm.LLMError as e:
            # The run itself worked, so keep its result and just say why there is no explanation.
            response["explanation_error"] = str(e)
    return response
