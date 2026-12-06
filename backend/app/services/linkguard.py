"""Step 1: is this link something we are willing to touch at all?

Only a plain https://github.com/<owner>/<repo> link passes. Everything else (other hosts, look-alike
domains, logins hidden in the link, ports, odd characters, extra paths) is refused before anything
is downloaded. Then GitHub itself is asked whether the repository exists, is public and is not huge."""
import logging
import re
from urllib.parse import urlsplit

import httpx

from app import config

log = logging.getLogger("reponza.linkguard")

OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")
MAX_URL_CHARS = 200


class BadLink(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def screen_github_url(raw: str) -> tuple[str, str, str]:
    """(owner, repo, clean url) for an acceptable link, else BadLink with the reason (kept private)."""
    url = (raw or "").strip()
    if not url or len(url) > MAX_URL_CHARS:
        raise BadLink("empty or too long")
    if not url.isascii() or any(c.isspace() or ord(c) < 32 for c in url):
        raise BadLink("unusual characters (look-alike letters or control characters)")
    if any(c in url for c in "%@\\#?"):
        raise BadLink("encoded text, a login or a query in the link")
    parts = urlsplit(url)
    if parts.scheme.lower() != "https":
        raise BadLink("not https")
    if parts.netloc.lower() != "github.com":
        raise BadLink(f"host is not github.com ({parts.netloc[:60]})")
    if not re.fullmatch(r"/[^/]+/[^/]+/?", parts.path):          # exactly /owner/repo, no empty or extra parts
        raise BadLink("not exactly owner/repo")
    segments = parts.path.strip("/").split("/")
    owner, repo = segments[0], segments[1].removesuffix(".git")
    if not OWNER_RE.match(owner) or not REPO_RE.match(repo) or repo in {".", ".."}:
        raise BadLink("owner or repository name not allowed")
    return owner, repo, f"https://github.com/{owner}/{repo}"


def check_repo_exists(owner: str, repo: str) -> None:
    """Ask GitHub about the repository. Raises IngestError (imported late: ingest imports this module).
    If GitHub cannot be asked (rate limit, no internet) the check is skipped: the download itself is still
    limited by size, time and the file scan."""
    from app.services.ingest import IngestError

    headers = {"Accept": "application/vnd.github+json", "User-Agent": "reponza-ai"}
    if config.GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {config.GITHUB_TOKEN}"
    try:
        r = httpx.get(f"https://api.github.com/repos/{owner}/{repo}", headers=headers, timeout=8, follow_redirects=False)
    except httpx.HTTPError as e:
        log.info("GitHub check skipped (%s)", type(e).__name__)
        return
    if r.status_code == 404:
        raise IngestError("Could not find that repository. Is it public and the URL correct?")
    if r.status_code != 200:
        log.info("GitHub check skipped (HTTP %s)", r.status_code)
        return
    data = r.json()
    if data.get("private"):
        raise IngestError("That repository is not public.")
    # GitHub's `size` counts the whole history; we only download the latest files, so allow a wide margin here.
    if int(data.get("size") or 0) > config.MAX_REPO_MB * 1024 * 4:
        raise IngestError(f"That repository is too large (more than {config.MAX_REPO_MB} MB of code).")
