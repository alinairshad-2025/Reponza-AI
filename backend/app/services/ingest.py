"""Repository ingestion: clone a GitHub repo or extract an uploaded ZIP."""
import json
import re
import shutil
import subprocess
import uuid
import zipfile
from pathlib import Path

from app import config
from app.services.filters import is_ignored_dir

GITHUB_URL_RE = re.compile(
    r"^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?(\.git)?/?$"
)
PROJECT_ID_RE = re.compile(r"^[0-9a-f]{32}$")


class IngestError(Exception):
    """Raised for user-facing ingestion problems (bad URL, bad ZIP, too big...)."""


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


def clone_github(url: str) -> str:
    url = url.strip()
    if not GITHUB_URL_RE.match(url):
        raise IngestError(
            "Please provide a valid public GitHub URL, e.g. https://github.com/user/repo"
        )
    repo_name = url.rstrip("/").split("/")[-1].removesuffix(".git")
    project_id, root = new_project_dir(repo_name)
    repo = root / "repo"
    try:
        subprocess.run(
            ["git", "clone", "--depth", "1", "--", url, str(repo)],
            check=True,
            capture_output=True,
            text=True,
            timeout=config.CLONE_TIMEOUT_SEC,
        )
    except subprocess.TimeoutExpired:
        shutil.rmtree(root, ignore_errors=True)
        raise IngestError("Cloning took too long. Try a smaller repository.")
    except subprocess.CalledProcessError:
        shutil.rmtree(root, ignore_errors=True)
        raise IngestError("Could not clone the repository. Is it public and the URL correct?")
    except FileNotFoundError:
        shutil.rmtree(root, ignore_errors=True)
        raise IngestError("git is not installed on the server.")
    shutil.rmtree(repo / ".git", ignore_errors=True)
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
    _flatten_single_root(repo)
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
