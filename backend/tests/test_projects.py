import io
import os
import tempfile
import zipfile

import pytest

os.environ["DATA_DIR"] = tempfile.mkdtemp()

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from tests.auth_helper import authenticate  # noqa: E402

client = TestClient(app)
authenticate(client)


def make_zip(files: dict[str, bytes | str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    return buf.getvalue()


@pytest.fixture()
def project_id():
    data = make_zip({
        "demo-main/app.py": "print('hi')\nx = 1\n",
        "demo-main/requirements.txt": "fastapi==0.115.6\n# comment\nuvicorn\n",
        "demo-main/package.json": '{"dependencies": {"react": "^18.0.0"}}',
        "demo-main/src/util.js": "export const a = 1;\n",
        "demo-main/node_modules/x/index.js": "ignored",
        "demo-main/logo.png": b"\x89PNG\x00\x00",
        "demo-main/data.bin": b"abc\x00def",
    })
    r = client.post("/api/projects/zip", files={"file": ("demo.zip", data, "application/zip")})
    assert r.status_code == 201
    return r.json()["project_id"]


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_tree_skips_ignored_and_binary(project_id):
    tree = client.get(f"/api/projects/{project_id}/tree").json()
    names = {c["name"] for c in tree["children"]}
    assert "app.py" in names and "src" in names
    assert "node_modules" not in names
    assert "logo.png" not in names and "data.bin" not in names


def test_overview(project_id):
    ov = client.get(f"/api/projects/{project_id}/overview").json()
    langs = {l["language"] for l in ov["languages"]}
    assert {"Python", "JavaScript", "JSON"} <= langs
    assert ov["dependencies"]["requirements.txt"] == ["fastapi==0.115.6", "uvicorn"]
    assert ov["dependencies"]["package.json"] == ["react@^18.0.0"]


def test_read_file(project_id):
    r = client.get(f"/api/projects/{project_id}/file", params={"path": "app.py"})
    assert r.status_code == 200
    assert r.json()["language"] == "Python"
    assert "print('hi')" in r.json()["content"]


def test_path_traversal_blocked(project_id):
    r = client.get(f"/api/projects/{project_id}/file", params={"path": "../../etc/passwd"})
    assert r.status_code in (403, 404)


def test_binary_file_rejected(project_id):
    r = client.get(f"/api/projects/{project_id}/file", params={"path": "data.bin"})
    assert r.status_code == 415


def test_zip_slip_blocked():
    data = make_zip({"../evil.txt": "x"})
    r = client.post("/api/projects/zip", files={"file": ("e.zip", data, "application/zip")})
    assert r.status_code == 400


def test_invalid_inputs():
    assert client.post("/api/projects/github", json={"url": "https://evil.com/a/b"}).status_code == 400
    assert client.post("/api/projects/zip", files={"file": ("a.txt", b"x")}).status_code == 400
    assert client.get("/api/projects/nothex/tree").status_code == 404


def test_delete(project_id):
    assert client.delete(f"/api/projects/{project_id}").status_code == 204
    assert client.get(f"/api/projects/{project_id}/tree").status_code == 404
