"""The safety checks on links and on downloaded files."""
import io
import os
import subprocess
import tarfile
import tempfile
from pathlib import Path

import httpx
import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from fastapi.testclient import TestClient  # noqa: E402

from app import config, db  # noqa: E402
from app.main import app  # noqa: E402
from app.services import abuse, fetcher, ingest, linkguard, repoguard  # noqa: E402
from tests.auth_helper import authenticate  # noqa: E402

client = TestClient(app)
authenticate(client, email="safety@example.com")

ELF = b"\x7fELF" + b"\x00" * 60
PE = b"MZ" + b"\x00" * 58 + (0x80).to_bytes(4, "little") + b"\x00" * 64 + b"PE\x00\x00" + b"\x00" * 20


def events(kind=None):
    with db.connect() as conn:
        q = "SELECT kind, detail FROM security_events" + (" WHERE kind = ?" if kind else "")
        return [tuple(r) for r in conn.execute(q, (kind,) if kind else ())]


# ---------------- 1. the link ----------------
@pytest.mark.parametrize("raw, clean", [
    ("https://github.com/pallets/itsdangerous", "https://github.com/pallets/itsdangerous"),
    ("  https://github.com/pallets/itsdangerous.git/ ", "https://github.com/pallets/itsdangerous"),
    ("https://GitHub.com/expressjs/cors", "https://github.com/expressjs/cors"),
    ("https://github.com/user/.github", "https://github.com/user/.github"),
])
def test_normal_github_links_pass(raw, clean):
    assert linkguard.screen_github_url(raw)[2] == clean


@pytest.mark.parametrize("raw", [
    "", "   ", "http://github.com/a/b", "ftp://github.com/a/b", "file:///etc/passwd", "git@github.com:a/b.git",
    "https://evil.com/a/b", "https://github.com.evil.com/a/b", "https://evil.com/github.com/a/b",
    "https://github.com@evil.com/a/b", "https://user:pass@github.com/a/b", "https://github.com:8080/a/b",
    "https://gіthub.com/a/b",                       # a Cyrillic "і"
    "https://github.com/a/b/tree/main", "https://github.com/a", "https://github.com//a/b", "https://github.com/a/../b",
    "https://github.com/a/b?x=1", "https://github.com/a/b#frag", "https://github.com/%2e%2e/b", "https://github.com/a/b\\c",
    "https://github.com/a/b c", "https://github.com/a\nb/c", "https://github.com/-bad/b", "https://github.com/a/..",
    "https://github.com/" + "a" * 60 + "/b", "https://github.com/a/" + "b" * 150, "https://127.0.0.1/a/b",
    "https://bit.ly/abc", "ext::sh -c 'touch /tmp/x'", "-u https://github.com/a/b", "--upload-pack=evil",
])
def test_everything_else_is_refused(raw):
    with pytest.raises(linkguard.BadLink):
        linkguard.screen_github_url(raw)


class FakeResponse:
    def __init__(self, status=200, data=None):
        self.status_code, self._data = status, data or {}

    def json(self):
        return self._data


def test_github_is_asked_if_the_repository_exists(monkeypatch):
    def answer(resp):
        monkeypatch.setattr(httpx, "get", lambda *a, **k: resp() if callable(resp) else resp)
    answer(FakeResponse(404))
    with pytest.raises(ingest.IngestError, match="Could not find"):
        linkguard.check_repo_exists("a", "b")
    answer(FakeResponse(200, {"private": True}))
    with pytest.raises(ingest.IngestError, match="not public"):
        linkguard.check_repo_exists("a", "b")
    answer(FakeResponse(200, {"private": False, "size": config.MAX_REPO_MB * 1024 * 5}))
    with pytest.raises(ingest.IngestError, match="too large"):
        linkguard.check_repo_exists("a", "b")
    answer(FakeResponse(200, {"private": False, "size": 500}))
    linkguard.check_repo_exists("a", "b")                              # fine
    answer(FakeResponse(403))
    linkguard.check_repo_exists("a", "b")                              # rate limited: skipped, not blocked

    def down():
        raise httpx.ConnectError("no internet")
    answer(down)
    linkguard.check_repo_exists("a", "b")                              # no internet: skipped


# ---------------- 2. the download ----------------
def test_the_box_has_no_extra_rights_and_never_gets_the_link_on_its_command_line():
    cmd = fetcher.sandbox_command("box1")
    joined = " ".join(cmd)
    for needed in ("--read-only", "--cap-drop ALL", "no-new-privileges", "--user 65534:65534", "--memory ", "--pids-limit", "--rm"):
        assert needed in joined
    assert "--privileged" not in cmd and "-v" not in cmd and "--volume" not in cmd and "--network host" not in joined
    assert "docker.sock" not in joined
    assert "https://github.com" not in joined          # the link goes in through the environment
    assert "core.symlinks=false" in joined and "--no-recurse-submodules" in joined and "protocol.allow=never" in joined


def make_tar(entries):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for name, kind, payload in entries:
            info = tarfile.TarInfo(name)
            if kind == "file":
                info.size = len(payload)
                tar.addfile(info, io.BytesIO(payload))
            elif kind == "dir":
                info.type = tarfile.DIRTYPE
                tar.addfile(info)
            elif kind == "symlink":
                info.type, info.linkname = tarfile.SYMTYPE, payload
                tar.addfile(info)
    return buf.getvalue()


def extract(tmp_path, entries):
    tar_path = tmp_path / "x.tar"
    tar_path.write_bytes(make_tar(entries))
    dest = tmp_path / "out"
    fetcher.safe_extract(tar_path, dest)
    return dest


def test_a_good_tar_is_unpacked(tmp_path):
    dest = extract(tmp_path, [("repo", "dir", b""), ("repo/src", "dir", b""), ("repo/src/a.py", "file", b"print(1)")])
    assert (dest / "src" / "a.py").read_text() == "print(1)"


def test_links_in_the_tar_are_not_unpacked(tmp_path):
    dest = extract(tmp_path, [("repo/ok.txt", "file", b"hi"), ("repo/evil", "symlink", "/etc/passwd")])
    assert (dest / "ok.txt").exists() and not (dest / "evil").exists() and not (dest / "evil").is_symlink()


@pytest.mark.parametrize("name", ["/etc/cron.d/x", "repo/../../escape.txt", "../escape.txt", "other/file.txt"])
def test_unsafe_tar_paths_are_refused(tmp_path, name):
    with pytest.raises(fetcher.FetchError):
        extract(tmp_path, [(name, "file", b"x")])
    assert not (tmp_path / "escape.txt").exists()


def test_a_tar_that_is_too_big_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MAX_REPO_FILES", 3)
    with pytest.raises(fetcher.FetchError, match="too large"):
        extract(tmp_path, [(f"repo/f{i}.txt", "file", b"x") for i in range(10)])


@pytest.fixture()
def fake_docker(monkeypatch):
    """Pretend Docker is ready and that `docker run` answers with `state`."""
    state = {"rc": 0, "stderr": "", "tar": make_tar([("repo/app.py", "file", b"print('hi')")]), "ran": []}
    monkeypatch.setattr(config, "FETCH_IN_SANDBOX", "auto")
    monkeypatch.setattr(fetcher, "sandbox_ready", lambda: True)

    def fake_run(cmd, **kw):
        state["ran"].append(cmd)
        if cmd[:2] == ["docker", "run"]:
            if kw.get("stdout") not in (None, subprocess.PIPE):
                kw["stdout"].write(state["tar"])
            return subprocess.CompletedProcess(cmd, state["rc"], "", state["stderr"])
        return subprocess.CompletedProcess(cmd, 0, "", "")
    monkeypatch.setattr(subprocess, "run", fake_run)
    return state


def test_download_in_the_box(fake_docker, tmp_path):
    dest = tmp_path / "repo"
    assert fetcher.fetch_repo("https://github.com/a/b", dest) == "box"
    assert (dest / "app.py").exists()
    run = next(c for c in fake_docker["ran"] if c[:2] == ["docker", "run"])
    assert "https://github.com/a/b" not in " ".join(run)
    assert any(c[:3] == ["docker", "rm", "-f"] for c in fake_docker["ran"])        # the box is removed afterwards


def test_a_missing_repository_is_a_normal_error_not_a_reason_to_leave_the_box(fake_docker, tmp_path, monkeypatch):
    fake_docker.update(rc=128, stderr="fatal: repository not found")
    monkeypatch.setattr(fetcher, "local_clone", lambda *a, **k: pytest.fail("must not fall back"))
    with pytest.raises(fetcher.FetchError, match="public"):
        fetcher.fetch_repo("https://github.com/a/b", tmp_path / "repo")


def test_when_docker_is_down_the_hardened_local_download_is_used(fake_docker, tmp_path, monkeypatch):
    fake_docker.update(rc=1, stderr="Cannot connect to the Docker daemon at npipe:// ... Is the docker daemon running?")
    called = []
    monkeypatch.setattr(fetcher, "local_clone", lambda url, dest, protocol="https": (called.append(url), Path(dest).mkdir(parents=True, exist_ok=True)))
    assert fetcher.fetch_repo("https://github.com/a/b", tmp_path / "repo") == "local"
    assert called == ["https://github.com/a/b"]


def test_always_mode_never_falls_back(fake_docker, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "FETCH_IN_SANDBOX", "always")
    fake_docker.update(rc=125, stderr="docker: Error response from daemon")
    monkeypatch.setattr(fetcher, "local_clone", lambda *a, **k: pytest.fail("must not fall back"))
    with pytest.raises(fetcher.FetchError, match="not available"):
        fetcher.fetch_repo("https://github.com/a/b", tmp_path / "repo")


def test_the_hardened_local_clone_turns_links_into_plain_files(tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    run = lambda *a: subprocess.run(["git", "-C", str(src), *a], check=True, capture_output=True)  # noqa: E731
    run("init", "-q")
    run("config", "user.email", "t@example.com")
    run("config", "user.name", "T")
    (src / "readme.txt").write_text("hello")
    os.symlink("/etc/passwd", src / "passwd-link")
    run("add", "-A")
    run("commit", "-q", "-m", "x")
    dest = tmp_path / "dest"
    fetcher.local_clone(str(src), dest, protocol="file")
    assert (dest / "readme.txt").read_text() == "hello"
    assert not (dest / "passwd-link").is_symlink()                     # written as a plain text file instead
    assert not (dest / ".git").exists()


def test_the_local_clone_refuses_other_protocols(tmp_path):
    with pytest.raises(fetcher.FetchError):
        fetcher.local_clone("ext::sh -c 'touch /tmp/pwned-by-reponza'", tmp_path / "d")
    assert not os.path.exists("/tmp/pwned-by-reponza")


# ---------------- 3. the files ----------------
def build_tree(root):
    (root / "src").mkdir(parents=True)
    (root / "src" / "app.py").write_text("print('hi')\n")
    (root / "run.sh").write_text("#!/bin/sh\necho hi\n")
    (root / "make.bat").write_text("@echo off\n")
    (root / "tool.exe").write_bytes(b"whatever")
    (root / "payload.bin").write_bytes(ELF)
    (root / "setup").write_bytes(PE)
    (root / "lib.dylib").write_bytes(b"x")
    os.symlink("/etc/passwd", root / "passwd-link")
    os.symlink("/etc", root / "etc-link")


def test_scan_removes_programs_and_links_but_keeps_code(tmp_path):
    build_tree(tmp_path)
    report = repoguard.scan_tree(tmp_path)
    left = sorted(p.name for p in tmp_path.rglob("*") if p.is_file() or p.is_symlink())
    assert left == ["app.py", "make.bat", "run.sh"]                 # text scripts stay: they are only ever read
    assert report.removed_programs == 4 and report.removed_links == 2 and report.files == 3


def test_scan_refuses_projects_that_are_too_big(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MAX_REPO_FILES", 5)
    for i in range(8):
        (tmp_path / f"f{i}.txt").write_text("x")
    with pytest.raises(repoguard.GuardFailed, match="files"):
        repoguard.scan_tree(tmp_path)


def test_scan_refuses_very_deep_folders(tmp_path):
    deep = tmp_path.joinpath(*["d"] * (repoguard.MAX_DEPTH + 2))
    deep.mkdir(parents=True)
    (deep / "x.txt").write_text("x")
    with pytest.raises(repoguard.GuardFailed, match="nested"):
        repoguard.scan_tree(tmp_path)


def test_antivirus_is_used_when_installed(tmp_path, monkeypatch):
    (tmp_path / "a.txt").write_text("x")
    monkeypatch.setattr(config, "ANTIVIRUS", "auto")
    monkeypatch.setattr(repoguard.shutil, "which", lambda name: "/usr/bin/clamscan")
    monkeypatch.setattr(repoguard.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a[0], 1, "a.txt: Eicar-Test-Signature FOUND\n", ""))
    with pytest.raises(repoguard.GuardFailed, match="antivirus"):
        repoguard.scan_tree(tmp_path)
    monkeypatch.setattr(config, "ANTIVIRUS", "off")
    repoguard.scan_tree(tmp_path)                                      # switched off: not asked


# ---------------- all together, through the API ----------------
@pytest.fixture()
def pipeline(monkeypatch):
    """GitHub 'exists' check passes and the download writes whatever `files` says (no network needed)."""
    abuse._hits.clear()
    state = {"files": {"app.py": b"print('hi')\n"}, "links": {}}
    monkeypatch.setattr(linkguard, "check_repo_exists", lambda owner, repo: None)
    monkeypatch.setattr(fetcher, "sandbox_ready", lambda: False)

    def fake_clone(url, dest, protocol="https"):
        dest = Path(dest)
        dest.mkdir(parents=True, exist_ok=True)
        for name, data in state["files"].items():
            (dest / name).write_bytes(data)
        for name, target in state["links"].items():
            os.symlink(target, dest / name)
    monkeypatch.setattr(fetcher, "local_clone", fake_clone)
    return state


def test_a_good_link_is_opened_and_cleaned(pipeline):
    pipeline["files"].update({"evil.exe": b"x", "payload": ELF})
    pipeline["links"]["secret"] = "/etc/passwd"
    r = client.post("/api/projects/github", json={"url": "https://github.com/ok/project"})
    assert r.status_code == 201
    pid = r.json()["project_id"]
    names = [c["name"] for c in client.get(f"/api/projects/{pid}/tree").json()["children"]]
    assert names == ["app.py"]
    meta = (config.PROJECTS_DIR / pid / "meta.json").read_text()
    assert '"removed_programs": 2' in meta and '"removed_links": 1' in meta


def test_a_bad_link_is_refused_and_written_to_the_private_log(pipeline):
    before = len(events("blocked_link"))
    r = client.post("/api/projects/github", json={"url": "https://github.com.evil.com/a/b"})
    assert r.status_code == 400 and "valid public GitHub URL" in r.json()["detail"]
    assert "evil" not in r.json()["detail"]                              # nothing about why is shown
    log = events("blocked_link")
    assert len(log) == before + 1 and "github.com.evil.com" in log[-1][1] and "host is not github.com" in log[-1][1]


def test_files_that_fail_the_scan_give_a_plain_message(pipeline, monkeypatch):
    monkeypatch.setattr(config, "MAX_REPO_FILES", 2)
    pipeline["files"] = {f"f{i}.py": b"x" for i in range(6)}
    before = len(events("blocked_link"))
    r = client.post("/api/projects/github", json={"url": "https://github.com/ok/big"})
    assert r.status_code == 400 and r.json()["detail"] == ingest.SAFETY_MESSAGE
    assert "files" in events("blocked_link")[-1][1] and len(events("blocked_link")) == before + 1
    assert not any(p.name for p in config.PROJECTS_DIR.iterdir() if not (p / "repo").exists())   # nothing half-made is left behind


def test_the_scan_also_cleans_zip_uploads(pipeline):
    buf = io.BytesIO()
    import zipfile
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("demo/app.py", "print(1)")
        zf.writestr("demo/virus.exe", "MZ....")
        zf.writestr("demo/lib.so", ELF)
    r = client.post("/api/projects/zip", files={"file": ("demo.zip", buf.getvalue(), "application/zip")})
    assert r.status_code == 201
    names = [c["name"] for c in client.get(f"/api/projects/{r.json()['project_id']}/tree").json()["children"]]
    assert names == ["app.py"]


def test_too_many_projects_in_an_hour_are_slowed_down(pipeline, monkeypatch):
    monkeypatch.setattr(config, "PROJECTS_PER_HOUR", 3)
    codes = [client.post("/api/projects/github", json={"url": "https://nope.example/a/b"}).status_code for _ in range(5)]
    assert codes == [400, 400, 400, 429, 429]


def test_every_answer_carries_the_safety_headers():
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "no-referrer"


# ---------------- hosting ----------------
def test_several_website_addresses_can_be_allowed():
    assert config.parse_origins("https://a.vercel.app/, https://b.example.com") == ["https://a.vercel.app", "https://b.example.com"]
    assert config.parse_origins("") == ["http://localhost:5173"]


def test_practice_can_be_switched_off_for_hosts_without_docker(monkeypatch):
    monkeypatch.setattr(config, "PRACTICE_ENABLED", False)
    status = client.get("/api/practice/status").json()
    assert status["docker_available"] is False and "your own computer" in status["message"]
    r = client.post("/api/practice/run", json={"code": "print(1)"})
    assert r.status_code == 503 and "Docker" in r.json()["detail"]


def test_sql_is_translated_for_postgres_and_rows_work_like_sqlite_rows():
    assert db.to_postgres_sql("SELECT * FROM users WHERE email = ? AND id = ?") == "SELECT * FROM users WHERE email = %s AND id = %s"
    row = db.Row(zip(["id", "name"], ["u1", "Ali"]))
    assert row["name"] == "Ali" and row[0] == "u1" and tuple(row) == ("u1", "Ali") and row


# ---------------- download without git (hosts that have no git) ----------------
def github_zip(entries):
    buf = io.BytesIO()
    import zipfile
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in entries.items():
            info = zipfile.ZipInfo(name)
            info.compress_type = zipfile.ZIP_DEFLATED
            if isinstance(data, tuple):                       # ("symlink", target)
                info.external_attr = (0o120777 << 16)
                zf.writestr(info, data[1])
            else:
                info.external_attr = (0o100644 << 16)
                zf.writestr(info, data)
    return buf.getvalue()


def mock_client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False)


def test_zip_download_follows_github_redirects_and_drops_the_top_folder(tmp_path):
    body = github_zip({"proj-abc123/app.py": "print(1)", "proj-abc123/src/util.py": "x = 1"})
    seen = []

    def handler(request):
        seen.append(str(request.url))
        if request.url.host == "github.com":
            return httpx.Response(302, headers={"location": "https://codeload.github.com/a/b/zip/HEAD"})
        return httpx.Response(200, content=body)
    fetcher.zip_download("https://github.com/a/b", tmp_path / "repo", client=mock_client(handler))
    assert seen[0] == "https://github.com/a/b/archive/HEAD.zip" and "codeload.github.com" in seen[1]
    assert (tmp_path / "repo" / "app.py").read_text() == "print(1)" and (tmp_path / "repo" / "src" / "util.py").exists()


@pytest.mark.parametrize("location", ["https://evil.example/x.zip", "http://codeload.github.com/x.zip", "https://github.com.evil.com/x.zip",
                                      "file:///etc/passwd", "https://127.0.0.1/x.zip", "https://169.254.169.254/latest/meta-data/"])
def test_zip_download_never_follows_a_redirect_outside_github(tmp_path, location):
    def handler(request):
        if request.url.host == "github.com":
            return httpx.Response(302, headers={"location": location})
        pytest.fail("must not contact " + str(request.url))
    with pytest.raises(fetcher.FetchError):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "repo", client=mock_client(handler))


def test_zip_download_not_found_and_endless_redirects(tmp_path):
    with pytest.raises(fetcher.FetchError, match="public"):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "r1", client=mock_client(lambda r: httpx.Response(404)))
    loop = lambda r: httpx.Response(302, headers={"location": "https://github.com/loop"})  # noqa: E731
    with pytest.raises(fetcher.FetchError):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "r2", client=mock_client(loop))


def test_zip_download_stops_when_the_download_is_too_big(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MAX_REPO_MB", 1)
    big = github_zip({"p/blob.txt": "A" * 3_000_000})                 # compresses small, but expands past the limit
    assert len(big) < 1024 * 1024
    with pytest.raises(fetcher.FetchError, match="too large"):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "r", client=mock_client(lambda r: httpx.Response(200, content=big)))
    huge = b"PK" + os.urandom(2_000_000)                                # a download larger than the limit while streaming
    with pytest.raises(fetcher.FetchError, match="too large"):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "r2", client=mock_client(lambda r: httpx.Response(200, content=huge)))


def test_zip_download_skips_links_and_unsafe_names(tmp_path):
    body = github_zip({"p/ok.txt": "fine", "p/link": ("symlink", "/etc/passwd"), "p/../../escape.txt": "x",
                       "p/sub\\evil.txt": "x", "/abs.txt": "x", "toplevel.txt": "x"})
    fetcher.zip_download("https://github.com/a/b", tmp_path / "repo", client=mock_client(lambda r: httpx.Response(200, content=body)))
    assert sorted(p.name for p in (tmp_path / "repo").rglob("*") if p.is_file()) == ["ok.txt"]
    assert not (tmp_path / "escape.txt").exists() and not (tmp_path / "repo" / "link").exists()


def test_zip_download_rejects_something_that_is_not_a_zip(tmp_path):
    with pytest.raises(fetcher.FetchError, match="not a zip"):
        fetcher.zip_download("https://github.com/a/b", tmp_path / "r", client=mock_client(lambda r: httpx.Response(200, content=b"<html>hi</html>")))


def test_fetch_picks_git_or_zip_by_what_is_available(tmp_path, monkeypatch):
    monkeypatch.setattr(fetcher, "sandbox_ready", lambda: False)
    calls = []
    monkeypatch.setattr(fetcher, "local_clone", lambda url, dest, protocol="https": calls.append("git"))
    monkeypatch.setattr(fetcher, "zip_download", lambda url, dest, client=None: calls.append("zip"))
    monkeypatch.setattr(config, "FETCH_METHOD", "auto")
    monkeypatch.setattr(fetcher.shutil, "which", lambda name: "/usr/bin/git")
    assert fetcher.fetch_repo("https://github.com/a/b", tmp_path / "a") == "local"
    monkeypatch.setattr(fetcher.shutil, "which", lambda name: None)                 # a host without git
    assert fetcher.fetch_repo("https://github.com/a/b", tmp_path / "b") == "zip"
    monkeypatch.setattr(config, "FETCH_METHOD", "zip")
    monkeypatch.setattr(fetcher.shutil, "which", lambda name: "/usr/bin/git")
    assert fetcher.fetch_repo("https://github.com/a/b", tmp_path / "c") == "zip"
    assert calls == ["git", "zip", "zip"]


def test_the_whole_import_works_with_the_zip_download(pipeline, monkeypatch):
    body = github_zip({"proj-1/app.py": "print('hi')", "proj-1/tool.exe": "MZ", "proj-1/link": ("symlink", "/etc/passwd")})
    monkeypatch.setattr(config, "FETCH_METHOD", "zip")
    real = httpx.Client
    monkeypatch.setattr(fetcher.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=body)), follow_redirects=False))
    r = client.post("/api/projects/github", json={"url": "https://github.com/ok/zipped"})
    assert r.status_code == 201
    names = [c["name"] for c in client.get(f"/api/projects/{r.json()['project_id']}/tree").json()["children"]]
    assert names == ["app.py"]


def test_a_folder_that_cannot_be_written_falls_back_to_the_temp_folder():
    import subprocess as sp
    import sys
    code = "import os; os.environ['DATA_DIR']='/proc/no-such/place'; from app import config; print(config.DATA_DIR)"
    out = sp.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=Path(__file__).resolve().parent.parent)
    assert out.returncode == 0 and out.stdout.strip().endswith("reponza")
