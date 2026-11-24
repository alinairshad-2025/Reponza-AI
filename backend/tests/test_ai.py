"""Tests for chunking, indexing, retrieval and confidence rules, using a fake LLM
(no network, no API key needed)."""
import hashlib
import io
import json
import os
import re
import tempfile
import zipfile

import numpy as np
import pytest

os.environ["DATA_DIR"] = tempfile.mkdtemp()

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.services import chunker, llm, qa  # noqa: E402

client = TestClient(app)
DIM = 64


def _vec(text: str) -> np.ndarray:
    v = np.zeros(DIM, dtype=np.float32)
    for tok in re.findall(r"[a-z_]+", text.lower()):
        v[int(hashlib.md5(tok.encode()).hexdigest(), 16) % DIM] += 1
    n = np.linalg.norm(v)
    return v / n if n else v


class FakeLLM:
    """Deterministic stand-in for GeminiClient."""
    def __init__(self):
        self.last_prompt = ""

    def embed(self, texts, task_type):
        return np.vstack([_vec(t) for t in texts])

    def generate_json(self, system, prompt, schema):
        self.last_prompt = prompt
        return json.dumps({"statements": [
            {"text": "Login is checked in auth.py.", "evidence": "direct", "chunk_ids": [1]},
            {"text": "It probably uses sessions.", "evidence": "implied", "chunk_ids": [1, 99]},
            {"text": "Claims direct but cites nothing.", "evidence": "direct", "chunk_ids": []},
            {"text": "Maybe related to billing.", "evidence": "weak", "chunk_ids": [1]},
        ]})

    def generate_text(self, prompt):
        return "OK"


@pytest.fixture(autouse=True)
def fake_llm(monkeypatch):
    fake = FakeLLM()
    monkeypatch.setattr(llm, "_client", fake)
    return fake


def make_project() -> str:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("shop-main/auth.py", "def login(user, password):\n    return check_password(user, password)\n")
        zf.writestr("shop-main/billing.py", "def charge(card):\n    return gateway.pay(card)\n")
        zf.writestr("shop-main/README.md", "# Shop\nA tiny shop with login and billing.\n")
    r = client.post("/api/projects/zip", files={"file": ("shop.zip", buf.getvalue(), "application/zip")})
    return r.json()["project_id"]


# ---------- chunker ----------
def test_chunker_line_ranges_and_overlap():
    text = "\n".join(f"line {i}" for i in range(1, 101))
    chunks = chunker.chunk_text("a.py", text, max_lines=40, overlap=5)
    assert chunks[0].start_line == 1 and chunks[0].end_line == 40
    assert chunks[1].start_line == 36           # 5-line overlap
    assert chunks[-1].end_line == 100
    assert all("line" in c.text for c in chunks)


def test_chunker_skips_blank_and_handles_long_lines():
    assert chunker.chunk_text("a.py", "\n\n   \n") == []
    c = chunker.chunk_text("min.js", "x" * 50000)
    assert len(c) == 1 and len(c[0].text) <= 400


# ---------- confidence rules ----------
def test_confidence_rules():
    assert qa.confidence_for("direct", [1]) == "High"
    assert qa.confidence_for("implied", [2]) == "Medium"
    assert qa.confidence_for("weak", [1]) == "Low"
    assert qa.confidence_for("direct", []) == "Low"      # no evidence -> Low
    assert qa.confidence_for("nonsense", [1]) == "Low"


# ---------- indexing + ask ----------
def test_ask_before_index_is_409():
    pid = make_project()
    r = client.post(f"/api/projects/{pid}/ask", json={"question": "where is login?"})
    assert r.status_code == 409


def test_index_then_ask(fake_llm):
    pid = make_project()
    r = client.post(f"/api/projects/{pid}/index")
    assert r.status_code == 202
    st = client.get(f"/api/projects/{pid}/index/status").json()
    assert st["state"] == "ready" and st["chunk_count"] == 3 and st["done"] == 3

    r = client.post(f"/api/projects/{pid}/ask", json={"question": "where is the login password check?"})
    assert r.status_code == 200
    body = r.json()
    confs = [s["confidence"] for s in body["statements"]]
    assert confs == ["High", "Medium", "Low", "Low"]
    assert body["overall_confidence"] == "Low"
    # the hallucinated chunk id 99 is dropped; only real, retrieved sources are returned
    assert all(src["path"] in {"auth.py", "billing.py", "README.md"}
               for s in body["statements"] for src in s["sources"])
    assert body["statements"][2]["sources"] == []
    # retrieval put the relevant file in the prompt
    assert "auth.py" in fake_llm.last_prompt
    assert body["retrieved"][0]["path"] == "auth.py"


def test_double_index_rejected_while_running():
    from app.services import indexer
    pid = make_project()
    indexer.mark_started(pid)
    r = client.post(f"/api/projects/{pid}/index")
    assert r.status_code == 409


def test_bad_questions():
    pid = make_project()
    client.post(f"/api/projects/{pid}/index")
    assert client.post(f"/api/projects/{pid}/ask", json={"question": "   "}).status_code == 400
    assert client.post(f"/api/projects/{pid}/ask", json={"question": "x" * 2000}).status_code == 400
    assert client.post("/api/projects/" + "0" * 32 + "/ask", json={"question": "hi"}).status_code == 404


def test_overview_has_repo_name():
    pid = make_project()
    assert client.get(f"/api/projects/{pid}/overview").json()["name"] == "shop"


def test_llm_check_endpoint():
    r = client.get("/api/llm/check")
    assert r.status_code == 200 and r.json()["chat_reply"] == "OK"


def test_missing_key_gives_clear_error(monkeypatch):
    monkeypatch.setattr(llm, "_client", None)
    monkeypatch.setattr("app.config.GEMINI_API_KEY", "")
    r = client.get("/api/llm/check")
    assert r.status_code == 500 and "GEMINI_API_KEY" in r.json()["detail"]
