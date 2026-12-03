"""Decides what happened in a run from its exit code and error output.

This is plain code on purpose (SRS REQ-PRA-05): the language model is only used afterwards to
explain the mistake, never to decide whether there was one."""
import re
from dataclasses import dataclass

from app import config
from app.services.sandbox import SandboxResult

SYNTAX_TYPES = {"SyntaxError", "IndentationError", "TabError"}
EXC_RE = re.compile(r"^([A-Za-z_][\w.]*)(?::\s?(.*))?$")
FRAME_RE = re.compile(r'File "(?:/tmp/)?main\.py", line (\d+)')


@dataclass
class Analysis:
    category: str            # none | syntax_error | runtime_error | timeout | memory_limit | exit_code
    error: dict | None       # {"type": ..., "message": ..., "line": ...} when something went wrong


def clean_stderr(stderr: str) -> str:
    """Show the learner `main.py`, not the path inside the container."""
    return stderr.replace("/tmp/main.py", "main.py")


def _last_exception_line(stderr: str) -> tuple[str, str] | None:
    """The exception is the last line that is not indented. If Python printed a traceback (or a syntax error
    location), that line is the exception whatever it is called, so the learner's own exception classes work too.
    Without a traceback we only accept names that look like exceptions, so plain text on stderr is not mistaken for one."""
    has_traceback = "Traceback (most recent call last)" in stderr or bool(FRAME_RE.search(stderr))
    for line in reversed([l for l in stderr.splitlines() if l.strip()]):
        if line.startswith((" ", "\t")):
            continue   # code lines and carets of a traceback
        m = EXC_RE.match(line.strip())
        if not m:
            return None
        name = m.group(1)
        looks_like_exception = name.endswith(("Error", "Exception", "Exit", "Interrupt", "Warning")) or name in {"StopIteration", "KeyboardInterrupt", "GeneratorExit"}
        if has_traceback or looks_like_exception:
            return name, (m.group(2) or "").strip()
        return None
    return None


def _line_in_user_code(stderr: str) -> int | None:
    frames = FRAME_RE.findall(stderr)
    return int(frames[-1]) if frames else None


def classify(result: SandboxResult) -> Analysis:
    limit = config.SANDBOX_TIME_LIMIT_SEC
    if result.timed_out or result.exit_code == 124 or (
        result.exit_code == 137 and not result.oom_killed and result.duration_ms >= limit * 1000
    ):
        return Analysis("timeout", {"type": "TimeLimit", "message": f"The program ran for more than {limit} seconds and was stopped.", "line": None})
    if result.oom_killed:
        return Analysis("memory_limit", {"type": "MemoryLimit", "message": f"The program used more than {config.SANDBOX_MEMORY_MB} MB of memory and was stopped.", "line": None})
    if result.exit_code == 0:
        return Analysis("none", None)

    found = _last_exception_line(result.stderr)
    if found:
        kind, message = found
        category = "syntax_error" if kind.split(".")[-1] in SYNTAX_TYPES else "runtime_error"
        return Analysis(category, {"type": kind, "message": message, "line": _line_in_user_code(result.stderr)})
    return Analysis("exit_code", {"type": "ExitCode", "message": f"The program ended with exit code {result.exit_code}.", "line": None})
