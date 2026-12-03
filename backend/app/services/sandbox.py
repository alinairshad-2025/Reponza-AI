"""Runs a learner's Python code inside a throw-away Docker container.

Safety rules (SRS SAF-02 / REQ-PRA-02):
  * no network, no capabilities, non-root user, read-only file system (only a small /tmp)
  * limits for memory, processes and run time, plus a cap on the output we keep
  * the container is removed after every run
Code from imported repositories is never sent here; only code the user typed in the practice editor."""
import os
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass

from app import config

HOST_GRACE_SEC = 20            # extra wall-clock time for Docker itself (start-up, cleanup)
FLOOD_BYTES = 8 * 1024 * 1024  # a program printing this much is flooding us: stop it


class SandboxUnavailable(Exception):
    """Docker is missing, not running, or the sandbox image is not downloaded."""


@dataclass
class SandboxResult:
    exit_code: int | None
    stdout: str
    stderr: str
    duration_ms: int
    timed_out: bool = False      # the host-side safety timer fired
    oom_killed: bool = False     # Docker says the memory limit killed the program
    truncated: bool = False      # more output was produced than we keep


def inner_script(limit: int) -> str:
    """Runs inside the container: save the code, feed the user's input, run it with a time limit.
    `-u` keeps output unbuffered so what was printed before a timeout is not lost.
    `timeout` exits with 124 when the limit is reached."""
    return f'cat > /tmp/main.py && printf "%s" "$REPONZA_STDIN" | timeout -k 2 {limit} python -I -u /tmp/main.py'


def build_run_command(name: str) -> list[str]:
    mem = f"{config.SANDBOX_MEMORY_MB}m"
    return [
        "docker", "run", "--name", name, "-i", "--pull", "never",
        "--network", "none",
        "--memory", mem, "--memory-swap", mem, "--cpus", "1", "--pids-limit", "64",
        "--read-only", "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m,mode=1777",
        "--user", "65534:65534", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--ulimit", "nofile=64:64",
        "--label", "reponza.sandbox=1",
        "-e", "REPONZA_STDIN",          # the value travels in the environment, not on the command line
        config.SANDBOX_IMAGE, "sh", "-c", inner_script(config.SANDBOX_TIME_LIMIT_SEC),
    ]


class _Capped:
    """Reads a pipe on a background thread. Keeps at most `cap` bytes and only counts the rest."""

    def __init__(self, stream, cap: int):
        self.cap, self.total, self.buf = cap, 0, bytearray()
        self.thread = threading.Thread(target=self._run, args=(stream,), daemon=True)
        self.thread.start()

    def _run(self, stream):
        while True:
            chunk = stream.read1(4096)
            if not chunk:
                return
            self.total += len(chunk)
            room = self.cap - len(self.buf)
            if room > 0:
                self.buf += chunk[:room]

    @property
    def truncated(self) -> bool:
        return self.total > self.cap

    def text(self) -> str:
        return bytes(self.buf).decode("utf-8", errors="replace")


def _docker(*args: str, timeout: int = 15) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)


def docker_problem(stderr: str, exit_code: int | None) -> str | None:
    """Turns a failure of `docker run` itself (not of the user's program) into a plain message."""
    head = stderr[:600].lower()
    daemon_down = (
        "cannot connect to the docker daemon", "error during connect", "is the docker daemon running",
        "failed to connect to the docker api",   # newer Docker CLI / Docker Desktop wording
        "check if the daemon is running", "dockerdesktoplinuxengine",
    )
    if any(text in head for text in daemon_down):
        return "Docker is installed but not running. Start Docker Desktop and try again."
    if "no such image" in head or "unable to find image" in head or "pull access denied" in head:
        return f"The sandbox image is not on this machine yet. Run this once: docker pull {config.SANDBOX_IMAGE}"
    if exit_code == 125:
        first = stderr.strip().splitlines()[0] if stderr.strip() else "unknown error"
        return f"Docker could not start the sandbox: {first}"
    return None


def docker_status() -> dict:
    status = {"docker_available": False, "image_ready": False, "image": config.SANDBOX_IMAGE, "message": ""}
    try:
        info = _docker("info", "--format", "{{.ServerVersion}}", timeout=10)
    except FileNotFoundError:
        status["message"] = "Docker is not installed. Install Docker Desktop to use Practice and Debug."
        return status
    except subprocess.TimeoutExpired:
        status["message"] = "Docker did not answer in time. Is Docker Desktop still starting?"
        return status
    if info.returncode != 0:
        status["message"] = "Docker is installed but not running. Start Docker Desktop and try again."
        return status
    status["docker_available"] = True
    try:
        status["image_ready"] = _docker("image", "inspect", config.SANDBOX_IMAGE, timeout=10).returncode == 0
    except subprocess.TimeoutExpired:
        pass
    if not status["image_ready"]:
        status["message"] = f"The sandbox image is missing. Run this once: docker pull {config.SANDBOX_IMAGE}"
    return status


class DockerSandbox:
    _cleaned = False
    _lock = threading.Lock()

    def _cleanup_stale(self) -> None:
        """Remove containers left behind by an earlier crash (only once per server start)."""
        with self._lock:
            if DockerSandbox._cleaned:
                return
            DockerSandbox._cleaned = True
        try:
            ids = _docker("ps", "-aq", "--filter", "label=reponza.sandbox=1").stdout.split()
            if ids:
                _docker("rm", "-f", *ids)
        except Exception:  # noqa: BLE001 - best effort
            pass

    def _remove(self, name: str) -> None:
        try:
            _docker("rm", "-f", name)
        except Exception:  # noqa: BLE001
            pass

    def _oom_killed(self, name: str) -> bool:
        try:
            r = _docker("inspect", "-f", "{{.State.OOMKilled}}", name, timeout=10)
            return r.returncode == 0 and r.stdout.strip().lower() == "true"
        except Exception:  # noqa: BLE001
            return False

    def run(self, code: str, stdin: str = "") -> SandboxResult:
        self._cleanup_stale()
        name = f"reponza-run-{uuid.uuid4().hex[:12]}"
        cap = config.SANDBOX_MAX_OUTPUT_KB * 1024
        started = time.monotonic()
        try:
            proc = subprocess.Popen(
                build_run_command(name), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                env={**os.environ, "REPONZA_STDIN": stdin},
            )
        except FileNotFoundError:
            raise SandboxUnavailable("Docker is not installed on the server. Install Docker Desktop and restart the backend.")

        out, err = _Capped(proc.stdout, cap), _Capped(proc.stderr, cap)
        timed_out = flooded = False
        try:
            try:
                proc.stdin.write(code.encode("utf-8"))
                proc.stdin.close()
            except (BrokenPipeError, OSError):
                pass
            deadline = started + config.SANDBOX_TIME_LIMIT_SEC + HOST_GRACE_SEC
            while proc.poll() is None:
                if time.monotonic() > deadline:
                    timed_out = True
                    break
                if out.total + err.total > FLOOD_BYTES:
                    flooded = True
                    break
                time.sleep(0.05)
            if timed_out or flooded:
                self._remove(name)
                proc.kill()
            proc.wait(timeout=10)
            out.thread.join(2)
            err.thread.join(2)
            oom = False if (timed_out or flooded) else self._oom_killed(name)
        finally:
            self._remove(name)

        stderr = err.text()
        problem = None if (timed_out or flooded) else docker_problem(stderr, proc.returncode)
        if problem:
            raise SandboxUnavailable(problem)
        return SandboxResult(
            exit_code=proc.returncode, stdout=out.text(), stderr=stderr,
            duration_ms=int((time.monotonic() - started) * 1000),
            timed_out=timed_out, oom_killed=oom, truncated=out.truncated or err.truncated or flooded,
        )
