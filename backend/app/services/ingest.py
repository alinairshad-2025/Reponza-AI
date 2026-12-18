"""Repository ingestion: clone a GitHub repo or extract an uploaded ZIP."""
import json
import logging
import time
import re
import shutil
import subprocess
import uuid
import zipfile
from pathlib import Path

from app import config
from app.services import fetcher, linkguard, repoguard
from app.services.filters import is_ignored_dir

GITHUB_URL_RE = re.compile(
    r"^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?(\.git)?/?$"
)
log = logging.getLogger("reponza.ingest")
PROJECT_ID_RE = re.compile(r"^[0-9a-f]{32}$")


class IngestError(Exception):
    """Raised for user-facing ingestion problems (bad URL, bad ZIP, too big...)."""


class BlockedError(IngestError):
    """A safety check refused the project. `str(error)` is the plain message for the person;
    `reason` says why and goes only into the private security log."""

    def __init__(self, reason: str, message: str):
        super().__init__(message)
        self.reason = reason


SAFETY_MESSAGE = "This project could not be opened because it did not pass our safety checks."


def new_project_dir(name: str = "project") -> tuple[str, Path]:
    project_id = uuid.uuid4().hex
    root = config.PROJECTS_DIR / project_id
    (root / "repo").mkdir(parents=True)
    (root / "meta.json").write_text(json.dumps({"name": name}), encoding="utf-8")
    return project_id, root


def project_repo_path(project_id: str) -> Path:
    if not PROJECT_ID_RE.match(project_id):
        raise IngestError("Invalid project id.")
    repo = config.PROJECTS_DIR / project_id / "repo"
    if not repo.is_dir():
        raise IngestError("Project not found.")
    return repo


def _record_guard(root: Path, report: "repoguard.Report", how: str = "") -> None:
    meta_path = root / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta["guard"] = {**report.as_dict(), **({"fetched": how} if how else {})}
    meta_path.write_text(json.dumps(meta), encoding="utf-8")


def clone_github(url: str) -> str:
    """Link check -> does it exist on GitHub -> download in an isolated box -> scan the files. Any step may refuse."""
    try:
        owner, repo_name, clean_url = linkguard.screen_github_url(url)
    except linkguard.BadLink as e:
        raise BlockedError(e.reason, "Please provide a valid public GitHub URL, e.g. https://github.com/user/repo")
    linkguard.check_repo_exists(owner, repo_name)
    project_id, root = new_project_dir(repo_name)
    repo = root / "repo"
    try:
        t0 = time.monotonic()
        how = fetcher.fetch_repo(clean_url, repo)
        t_fetch = time.monotonic() - t0
        report = repoguard.scan_tree(repo)
        _record_guard(root, report, how)
        log.info("Opened %s/%s: downloaded by %s (%.1fs) and scanned (%.1fs), %d files kept, %d programs and %d links removed",
                 owner, repo_name, {"box": "Docker box", "zip": "GitHub zip"}.get(how, "git clone"),
                 t_fetch, time.monotonic() - t0 - t_fetch, report.files, report.removed_programs, report.removed_links)
    except fetcher.FetchError as e:
        shutil.rmtree(root, ignore_errors=True)
        raise IngestError(str(e))
    except repoguard.GuardFailed as e:
        shutil.rmtree(root, ignore_errors=True)
        raise BlockedError(e.reason, SAFETY_MESSAGE)
    except BaseException:
        shutil.rmtree(root, ignore_errors=True)
        raise
    return project_id


def extract_zip(zip_path: Path, name: str = "project") -> str:
    project_id, root = new_project_dir(name)
    repo = root / "repo"
    try:
        with zipfile.ZipFile(zip_path) as zf:
            members = zf.infolist()
            if len(members) > config.MAX_FILES * 4:
                raise IngestError("ZIP contains too many entries.")
            total = 0
            for m in members:
                total += m.file_size
                if total > config.MAX_ZIP_BYTES * 10:  # zip-bomb guard
                    raise IngestError("ZIP is too large once extracted.")
                target = (repo / m.filename).resolve()
                if not target.is_relative_to(repo.resolve()):  # zip-slip guard
                    raise IngestError("ZIP contains unsafe paths.")
            zf.extractall(repo)
    except zipfile.BadZipFile:
        shutil.rmtree(root, ignore_errors=True)
        raise IngestError("That file is not a valid ZIP archive.")
    except IngestError:
        shutil.rmtree(root, ignore_errors=True)
        raise
    try:
        report = repoguard.scan_tree(repo)
    except repoguard.GuardFailed as e:
        shutil.rmtree(root, ignore_errors=True)
        raise BlockedError(e.reason, SAFETY_MESSAGE)
    _flatten_single_root(repo)
    _record_guard(root, report, "zip")
    return project_id


def _flatten_single_root(repo: Path) -> None:
    """GitHub ZIPs wrap everything in one folder (repo-main/). Unwrap it."""
    entries = [p for p in repo.iterdir() if not is_ignored_dir(p.name) and p.name != "__MACOSX"]
    if len(entries) == 1 and entries[0].is_dir():
        inner = entries[0]
        for child in inner.iterdir():
            shutil.move(str(child), str(repo / child.name))
        inner.rmdir()
    shutil.rmtree(repo / "__MACOSX", ignore_errors=True)
