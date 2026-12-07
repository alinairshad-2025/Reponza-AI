"""Step 2: download a repository without trusting it.

Preferred way: a throw-away Docker box that only runs `git clone`. It has no extra rights, a read-only
system, small memory / process / time limits, and is deleted the moment it finishes. The files leave the box
as a tar stream which is checked entry by entry before anything is written to disk. The person never sees any of this.
If Docker is not ready the same clone runs locally with every git safety switch turned on."""
import logging
import os
import shutil
import subprocess
import tarfile
import tempfile
import time
import uuid
import zipfile
from pathlib import Path, PurePosixPath

import httpx

from app import config
from app.services import sandbox

log = logging.getLogger("reponza.fetcher")

# Switches for every clone: only https, no helpers, no submodules, links are written as plain text files, no hooks.
GIT_SAFETY = [
    "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
    "-c", "core.symlinks=false", "-c", "core.hooksPath=/dev/null",
    "-c", "transfer.fsckObjects=true", "-c", "credential.helper=",
]
CLONE_ARGS = ["clone", "--depth", "1", "--single-branch", "--no-tags", "--no-recurse-submodules", "--quiet", "--"]

_INNER = (
    "set -e; cd /work; "
    'git ' + " ".join(GIT_SAFETY) + " " + " ".join(CLONE_ARGS) + ' "$REPO_URL" repo; '
    "rm -rf repo/.git; tar -cf - repo"
)


class FetchError(Exception):
    """The download did not work (repository missing, too slow ...). The message is safe to show."""


def sandbox_command(name: str) -> list[str]:
    size_mb = config.MAX_REPO_MB + 20
    return [
        "docker", "run", "--rm", "--name", name, "--pull", "never",
        "--memory", "768m", "--memory-swap", "768m", "--cpus", "1", "--pids-limit", "128",
        "--read-only", "--tmpfs", f"/work:rw,noexec,nosuid,size={size_mb}m,mode=1777",
        "--user", "65534:65534", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--label", "reponza.fetch=1",
        "-e", "REPO_URL", "-e", "HOME=/work", "-e", "GIT_TERMINAL_PROMPT=0",   # the link travels in the environment, not in a command line
        "--entrypoint", "sh", config.FETCH_IMAGE, "-c", _INNER,
    ]


_ready_cache: tuple[float, bool] = (0.0, False)


def sandbox_ready() -> bool:
    """Is Docker running and the download image present? Remembered for 30 seconds."""
    global _ready_cache
    if config.FETCH_IN_SANDBOX == "never":
        return False
    at, value = _ready_cache
    if time.monotonic() - at < 30:
        return value
    ok = False
    try:
        ok = (sandbox._docker("info", "--format", "{{.ServerVersion}}", timeout=10).returncode == 0
              and sandbox._docker("image", "inspect", config.FETCH_IMAGE, timeout=10).returncode == 0)
    except (FileNotFoundError, subprocess.TimeoutExpired):
        ok = False
    _ready_cache = (time.monotonic(), ok)
    return ok


# ---------- checking what comes out of the box ----------
def safe_extract(tar_path: Path, dest: Path) -> None:
    """Unpack a tar file into `dest`, refusing anything that is not a plain file or folder inside `dest`."""
    limit = config.MAX_REPO_MB * 1024 * 1024
    total, count = 0, 0
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(tar_path) as tar:
        for member in tar:
            parts = PurePosixPath(member.name).parts
            if member.name.startswith("/") or ".." in parts or not parts:
                raise FetchError("The download contained an unsafe path.")
            if not (member.isfile() or member.isdir()):
                continue                              # links, devices ... are simply not unpacked
            if parts[0] != "repo":
                raise FetchError("The download had an unexpected layout.")
            rel = Path(*parts[1:]) if len(parts) > 1 else Path()
            target = dest / rel
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            count += 1
            total += member.size
            if count > config.MAX_REPO_FILES or total > limit:
                raise FetchError(f"That repository is too large (more than {config.MAX_REPO_MB} MB of code).")
            target.parent.mkdir(parents=True, exist_ok=True)
            src = tar.extractfile(member)
            with open(target, "wb") as out:
                shutil.copyfileobj(src, out)


# ---------- the two ways to download ----------
def _fetch_in_box(url: str, dest: Path) -> None:
    name = f"reponza-fetch-{uuid.uuid4().hex[:12]}"
    with tempfile.NamedTemporaryFile(suffix=".tar", delete=False) as tmp:
        tar_path = Path(tmp.name)
        try:
            proc = subprocess.run(
                sandbox_command(name), stdout=tmp, stderr=subprocess.PIPE, text=True,
                env={**os.environ, "REPO_URL": url}, timeout=config.CLONE_TIMEOUT_SEC + 20,
            )
        except subprocess.TimeoutExpired:
            _force_remove(name)
            tar_path.unlink(missing_ok=True)
            raise FetchError("Downloading took too long. Try a smaller repository.")
        except FileNotFoundError:
            tar_path.unlink(missing_ok=True)
            raise _BoxUnavailable("docker is not installed")
    try:
        if proc.returncode != 0:
            problem = sandbox.docker_problem(proc.stderr or "", proc.returncode)
            if problem or proc.returncode in (125, 126, 127):
                raise _BoxUnavailable(problem or f"docker exit code {proc.returncode}")
            raise FetchError("Could not download the repository. Is it public and the URL correct?")
        safe_extract(tar_path, dest)
    finally:
        tar_path.unlink(missing_ok=True)
        _force_remove(name)     # normally already gone (--rm); this catches a crash half way


def _force_remove(name: str) -> None:
    try:
        sandbox._docker("rm", "-f", name, timeout=15)
    except Exception:  # noqa: BLE001
        pass


class _BoxUnavailable(Exception):
    """The Docker box itself could not be used (not the repository's fault)."""


def local_clone(url: str, dest: Path, protocol: str = "https") -> None:
    """The same clone, run directly on this computer, with all the safety switches on."""
    safety = list(GIT_SAFETY)
    if protocol != "https":                      # only used by the tests (a local folder instead of GitHub)
        safety = [a.replace("protocol.https.allow=always", f"protocol.{protocol}.allow=always") for a in safety]
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "echo", "GCM_INTERACTIVE": "never"}
    try:
        subprocess.run(["git", *safety, *CLONE_ARGS, url, str(dest)], check=True, capture_output=True, text=True,
                       timeout=config.CLONE_TIMEOUT_SEC, env=env)
    except subprocess.TimeoutExpired:
        raise FetchError("Downloading took too long. Try a smaller repository.")
    except subprocess.CalledProcessError:
        raise FetchError("Could not download the repository. Is it public and the URL correct?")
    except FileNotFoundError:
        raise FetchError("git is not installed on the server.")
    shutil.rmtree(Path(dest) / ".git", ignore_errors=True)


# ---------- download without git: GitHub's own zip of the latest files ----------
ZIP_HOSTS = {"github.com", "codeload.github.com"}
MAX_REDIRECTS = 4


def _zip_url(url: str) -> str:
    return url.rstrip("/") + "/archive/HEAD.zip"


def zip_download(url: str, dest: Path, client: httpx.Client | None = None) -> None:
    """Fetch https://github.com/<owner>/<repo> as a zip, check it, and unpack it into `dest`.
    Redirects are followed one by one and only to GitHub's own hosts; the size is limited while it downloads."""
    own_client = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(30.0), follow_redirects=False)
    limit = config.MAX_REPO_MB * 1024 * 1024
    deadline = time.monotonic() + config.CLONE_TIMEOUT_SEC
    target = _zip_url(url)
    with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as tmp:
        zip_path = Path(tmp.name)
    try:
        for _ in range(MAX_REDIRECTS + 1):
            parts = httpx.URL(target)
            if parts.scheme != "https" or parts.host not in ZIP_HOSTS:
                raise FetchError("Could not download the repository. Is it public and the URL correct?")
            try:
                with client.stream("GET", target, headers={"User-Agent": "reponza-ai"}) as r:
                    if r.is_redirect:
                        target = str(httpx.URL(target).join(r.headers.get("location", "")))
                        continue
                    if r.status_code != 200:
                        raise FetchError("Could not download the repository. Is it public and the URL correct?")
                    size = 0
                    with open(zip_path, "wb") as out:
                        for chunk in r.iter_bytes(64 * 1024):
                            size += len(chunk)
                            if size > limit or time.monotonic() > deadline:
                                raise FetchError(f"That repository is too large (more than {config.MAX_REPO_MB} MB of code).")
                            out.write(chunk)
                break
            except httpx.HTTPError:
                raise FetchError("Could not reach GitHub. Please try again.")
        else:
            raise FetchError("Could not download the repository. Is it public and the URL correct?")
        _safe_unzip(zip_path, Path(dest))
    finally:
        zip_path.unlink(missing_ok=True)
        if own_client:
            client.close()


def _safe_unzip(zip_path: Path, dest: Path) -> None:
    """Unpack GitHub's zip (everything sits in one folder `repo-<commit>/`) into `dest`, skipping links."""
    limit = config.MAX_REPO_MB * 1024 * 1024
    try:
        zf = zipfile.ZipFile(zip_path)
    except zipfile.BadZipFile:
        raise FetchError("GitHub sent something that is not a zip file.")
    with zf:
        members = [m for m in zf.infolist() if not m.is_dir()]
        if len(members) > config.MAX_REPO_FILES or sum(m.file_size for m in members) > limit:
            raise FetchError(f"That repository is too large (more than {config.MAX_REPO_MB} MB of code).")
        dest.mkdir(parents=True, exist_ok=True)
        for m in members:
            parts = PurePosixPath(m.filename).parts
            if m.filename.startswith("/") or ".." in parts or "\\" in m.filename or len(parts) < 2:
                continue                                    # unsafe or outside the project folder: skipped
            if (m.external_attr >> 16) & 0o170000 == 0o120000:
                continue                                    # a link: skipped
            target = dest.joinpath(*parts[1:])              # drop the top folder
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(m) as src, open(target, "wb") as out:
                shutil.copyfileobj(src, out)


def fetch_repo(url: str, dest: Path) -> str:
    """Download `url` into `dest`. Returns "box", "local" or "zip" (how it was done) for the log."""
    dest = Path(dest)
    if config.FETCH_IN_SANDBOX != "never" and sandbox_ready():
        try:
            _fetch_in_box(url, dest)
            return "box"
        except _BoxUnavailable as e:
            if config.FETCH_IN_SANDBOX == "always":
                raise FetchError("The safe download box (Docker) is not available right now. Please try again later.")
            log.warning("Docker box not usable (%s); using the hardened local download instead", e)
            shutil.rmtree(dest, ignore_errors=True)
            dest.mkdir(parents=True, exist_ok=True)
    elif config.FETCH_IN_SANDBOX == "always":
        raise FetchError("The safe download box (Docker) is not available right now. Please try again later.")
    shutil.rmtree(dest, ignore_errors=True)
    use_git = config.FETCH_METHOD == "git" or (config.FETCH_METHOD != "zip" and shutil.which("git"))
    if use_git:
        local_clone(url, dest)           # git wants an empty or missing folder
        return "local"
    zip_download(url, dest)
    return "zip"
