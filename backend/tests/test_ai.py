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
from tests.auth_helper import authenticate  # noqa: E402
from app.services import chunker, llm, qa  # noqa: E402

client = TestClient(app)
authenticate(client)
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
            # exact lines inside excerpt 1
            {"text": "Login is checked in auth.py.", "evidence": "direct",
             "citations": [{"chunk_id": 1, "start_line": 2, "end_line": 2}]},
            # one real citation + one invented excerpt number (99)
            {"text": "It probably uses sessions.", "evidence": "implied",
             "citations": [{"chunk_id": 1, "start_line": 1, "end_line": 2}, {"chunk_id": 99, "start_line": 1, "end_line": 3}]},
            # claims "direct" but cites nothing
            {"text": "Claims direct but cites nothing.", "evidence": "direct", "citations": []},
            # lines far outside the excerpt -> falls back to the whole excerpt
            {"text": "Maybe related to billing.", "evidence": "weak",
             "citations": [{"chunk_id": 1, "start_line": 500, "end_line": 510}]},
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
    sts = body["statements"]
    # exact lines survive; the invented excerpt number 99 is dropped
    assert sts[0]["sources"] == [{"path": "auth.py", "start_line": 2, "end_line": 2}]
    assert sts[1]["sources"] == [{"path": "auth.py", "start_line": 1, "end_line": 2}]
    assert sts[2]["sources"] == []
    # out-of-range lines fall back to the whole (real) excerpt
    assert sts[3]["sources"] == [{"path": "auth.py", "start_line": 1, "end_line": 2}]
    # retrieval put the relevant file in the prompt, with real line numbers
    assert "auth.py" in fake_llm.last_prompt
    assert "   1 | def login(user, password):" in fake_llm.last_prompt
    assert "   2 |     return check_password(user, password)" in fake_llm.last_prompt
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


# ---------- citation resolver ----------
class _C:  # minimal stand-in for LLMCitation
    def __init__(self, chunk_id, start_line, end_line):
        self.chunk_id, self.start_line, self.end_line = chunk_id, start_line, end_line


def _retrieved():
    a = chunker.Chunk("a.py", 10, 49, "x")
    b = chunker.Chunk("b.py", 1, 20, "y")
    return [(a, 0.9), (b, 0.8)]


def test_resolve_keeps_exact_lines():
    assert qa.resolve_citations([_C(1, 20, 22)], _retrieved()) == [
        {"path": "a.py", "start_line": 20, "end_line": 22}
    ]


def test_resolve_drops_unknown_excerpts_and_handles_empty():
    assert qa.resolve_citations([_C(0, 1, 2), _C(3, 1, 2), _C(-1, 1, 1)], _retrieved()) == []
    assert qa.resolve_citations([], _retrieved()) == []


def test_resolve_swaps_reversed_and_clamps_partly_outside():
    out = qa.resolve_citations([_C(1, 25, 22), _C(2, 15, 40)], _retrieved())
    assert out == [
        {"path": "a.py", "start_line": 22, "end_line": 25},
        {"path": "b.py", "start_line": 15, "end_line": 20},      # clamped to the excerpt
    ]


def test_resolve_falls_back_to_whole_excerpt_when_fully_outside():
    assert qa.resolve_citations([_C(1, 900, 910)], _retrieved()) == [
        {"path": "a.py", "start_line": 10, "end_line": 49}
    ]


def test_resolve_merges_overlapping_and_touching_ranges():
    out = qa.resolve_citations([_C(1, 20, 24), _C(1, 22, 30), _C(1, 31, 33), _C(1, 40, 41)], _retrieved())
    assert out == [
        {"path": "a.py", "start_line": 20, "end_line": 33},
        {"path": "a.py", "start_line": 40, "end_line": 41},
    ]
