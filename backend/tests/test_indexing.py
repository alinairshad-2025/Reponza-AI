"""Indexing: batches go to Gemini one after another or a few at once, and the result must be identical."""
import io
import json
import os
import tempfile
import zipfile

import numpy as np
import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402
from app.main import app  # noqa: E402
from app import db  # noqa: E402
from app.services import embedcache, indexer, llm, vectorstore  # noqa: E402
from tests.auth_helper import authenticate  # noqa: E402

client = TestClient(app)
authenticate(client, email="indexing@example.com")


@pytest.fixture(autouse=True)
def empty_cache(monkeypatch):
    """Every test starts with nothing remembered, so it really calls the (fake) Gemini.
    The fake vectors have 4 numbers, so the vector size is set to match (the cache checks it)."""
    monkeypatch.setattr(config, "EMBED_DIM", 4)
    with db.connect() as conn:
        conn.execute("DELETE FROM embed_cache")
    yield


def fake_vectors(texts):
    """A different, predictable vector for every text, so a mix-up in order would show."""
    return np.array([[len(t) % 97, sum(map(ord, t[:20])) % 89, 1.0, 0.5] for t in texts], dtype=np.float32)


class FakeLLM:
    def __init__(self):
        self.calls = 0

    def embed(self, texts, task_type):
        self.calls += 1
        import time
        time.sleep(0.01 * (5 - self.calls % 5))      # batches finish in a different order than they started
        return fake_vectors(texts)


def make_project(files=40):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for i in range(files):
            zf.writestr(f"demo/mod{i}.py", "\n".join(f"def f{i}_{n}(): return {n} + {i}" for n in range(120)))
    r = client.post("/api/projects/zip", files={"file": ("demo.zip", buf.getvalue(), "application/zip")})
    assert r.status_code == 201, r.text
    return r.json()["project_id"]


def stored(pid):
    d = vectorstore.index_dir(pid)
    return np.load(d / "embeddings.npy"), json.loads((d / "chunks.json").read_text())


@pytest.mark.parametrize("workers", [1, 3])
def test_indexing_keeps_every_vector_with_its_chunk(monkeypatch, workers):
    monkeypatch.setattr(config, "EMBED_WORKERS", workers)
    monkeypatch.setattr(config, "EMBED_BATCH", 8)
    fake = FakeLLM()
    monkeypatch.setattr(llm, "get_llm", lambda: fake)
    pid = make_project()
    indexer.mark_started(pid)
    indexer.run_index(pid)
    status = indexer.read_status(pid)
    assert status["state"] == "ready" and status["done"] == status["total"] == status["chunk_count"]
    vectors, chunks = stored(pid)
    assert len(vectors) == len(chunks) > 8 * 3 and fake.calls > 3
    # vector number i must belong to chunk number i, whatever order the batches finished in
    from app.services import chunker
    texts = [chunker.Chunk(**c).embed_text() if isinstance(c, dict) else c for c in chunks]
    assert np.allclose(vectors, fake_vectors(texts), atol=1e-6)


def test_workers_and_one_by_one_give_the_same_index(monkeypatch):
    results = []
    for workers in (1, 4):
        monkeypatch.setattr(config, "EMBED_WORKERS", workers)
        monkeypatch.setattr(config, "EMBED_BATCH", 6)
        monkeypatch.setattr(llm, "get_llm", lambda: FakeLLM())
        pid = make_project(20)
        indexer.mark_started(pid)
        indexer.run_index(pid)
        results.append(stored(pid)[0])
    assert np.allclose(results[0], results[1])


def test_a_quota_error_after_some_batches_keeps_what_was_done_and_stays_usable(monkeypatch):
    class Failing(FakeLLM):
        def embed(self, texts, task_type):
            self.calls += 1
            if self.calls == 3:
                raise llm.LLMError("Gemini rate limit / free quota reached. Wait a few minutes and try again.", 429)
            return fake_vectors(texts)
    monkeypatch.setattr(config, "EMBED_WORKERS", 1)
    monkeypatch.setattr(config, "EMBED_BATCH", 8)
    monkeypatch.setattr(llm, "get_llm", lambda: Failing())
    pid = make_project()
    indexer.mark_started(pid)
    indexer.run_index(pid)
    st = indexer.read_status(pid)
    assert st["state"] == "ready" and st["partial"] is True and "quota" in st["partial_reason"]
    assert st["chunk_count"] == 16 and st["total"] > 16                  # two batches of 8 were done
    vectors, chunks = stored(pid)
    assert len(vectors) == len(chunks) == 16                             # the saved index holds exactly those, in step


def test_a_quota_error_on_the_very_first_batch_is_an_error(monkeypatch):
    class Failing(FakeLLM):
        def embed(self, texts, task_type):
            raise llm.LLMError("Gemini rate limit / free quota reached. Wait a few minutes and try again.", 429)
    monkeypatch.setattr(llm, "get_llm", lambda: Failing())
    pid = make_project()
    indexer.mark_started(pid)
    indexer.run_index(pid)
    st = indexer.read_status(pid)
    assert st["state"] == "error" and "quota" in st["error"]


def test_the_timing_line_tells_where_the_time_went(monkeypatch, caplog):
    monkeypatch.setattr(config, "EMBED_BATCH", 10)
    monkeypatch.setattr(llm, "get_llm", lambda: FakeLLM())
    pid = make_project(10)
    indexer.mark_started(pid)
    with caplog.at_level("INFO", logger="reponza.indexer"):
        indexer.run_index(pid)
    line = next(r.getMessage() for r in caplog.records if "Indexed" in r.getMessage())
    assert "Gemini embeddings" in line and "Reading files" in line and "total" in line


# ---------------- staying inside the quota ----------------
class FakeClock:
    def __init__(self):
        self.now = 1000.0
        self.slept = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def make_pacer(texts=90, tokens=25000):
    fc = FakeClock()
    return llm.Pacer(texts, tokens, clock=fc.clock, sleep=fc.sleep), fc


def test_pacer_lets_a_small_amount_through_at_once():
    pacer, fc = make_pacer()
    assert pacer.acquire(32, 8000) == 0 and pacer.acquire(32, 8000) == 0 and fc.slept == []


def test_pacer_waits_when_the_texts_per_minute_would_be_exceeded():
    pacer, fc = make_pacer(texts=90, tokens=0)
    for _ in range(2):
        pacer.acquire(32, 1)                       # 64 texts in this minute
    waited = pacer.acquire(32, 1)                  # 96 > 90: has to wait for the first batch to leave the minute
    assert waited == pytest.approx(60, abs=0.01)


def test_pacer_waits_when_the_tokens_per_minute_would_be_exceeded():
    pacer, fc = make_pacer(texts=0, tokens=25000)
    pacer.acquire(10, 16000)
    assert pacer.acquire(10, 16000) == pytest.approx(60, abs=0.01)     # 32k > 25k
    fc.now += 200                                                      # a quiet period: everything has left the window
    assert pacer.acquire(10, 16000) == 0


def test_pacer_never_blocks_a_batch_that_is_bigger_than_the_limit_itself():
    pacer, fc = make_pacer(texts=10, tokens=0)
    assert pacer.acquire(32, 1) == 0               # would never fit: go ahead alone instead of waiting forever


def test_pacer_can_be_switched_off():
    pacer, fc = make_pacer(texts=0, tokens=0)
    assert pacer.acquire(10_000, 10_000_000) == 0 and fc.slept == []


def test_pacer_gives_each_thread_its_own_slot():
    fc = FakeClock()
    pacer = llm.Pacer(32, 0, clock=fc.clock, sleep=lambda seconds: None)   # time stands still: only the plan is checked
    import threading
    waits = []
    threads = [threading.Thread(target=lambda: waits.append(pacer.acquire(32, 1))) for _ in range(3)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(round(w) for w in waits) == [0, 60, 120]


def api_error(code, message, details=None):
    from google.genai import errors
    return errors.ClientError(code, {"error": {"code": code, "message": message, "status": "RESOURCE_EXHAUSTED",
                                               "details": details or []}})


def test_the_wait_gemini_asks_for_is_read_from_the_error():
    assert llm.retry_delay_seconds(api_error(429, "Quota exceeded. Please retry in 12.5s.")) == 12.5
    assert llm.retry_delay_seconds(api_error(429, "Quota exceeded", [{"retryDelay": "34s"}])) == 34
    assert llm.retry_delay_seconds(api_error(429, "Quota exceeded")) is None


def test_indexing_waits_for_the_quota_instead_of_giving_up(monkeypatch):
    waits = []
    monkeypatch.setattr(llm.time, "sleep", waits.append)
    calls = {"n": 0}

    def flaky():
        calls["n"] += 1
        if calls["n"] <= 3:
            raise api_error(429, "Quota exceeded. Please retry in 40s.")
        return "ok"
    assert llm._with_retry(flaky, waits=llm.EMBED_RETRY_WAITS, patient=True) == "ok"
    assert waits == [41, 41, 61 - 0] or waits[:2] == [41, 41]          # follows Gemini's number, at least our own wait
    assert all(w <= llm.MAX_SERVER_WAIT for w in waits)


def test_a_question_does_not_wait_long(monkeypatch):
    waits = []
    monkeypatch.setattr(llm.time, "sleep", waits.append)
    with pytest.raises(llm.LLMError):
        llm._with_retry(lambda: (_ for _ in ()).throw(api_error(429, "Please retry in 50s.")))
    assert waits == llm.RETRY_WAITS                                    # short waits for chat answers, as before


# ---------------- nothing is embedded twice ----------------
def test_indexing_the_same_code_again_sends_nothing_to_gemini(monkeypatch):
    monkeypatch.setattr(config, "EMBED_BATCH", 8)
    first = FakeLLM()
    monkeypatch.setattr(llm, "get_llm", lambda: first)
    pid = make_project(12)
    indexer.mark_started(pid)
    indexer.run_index(pid)
    assert first.calls > 0
    second = FakeLLM()
    monkeypatch.setattr(llm, "get_llm", lambda: second)
    pid2 = make_project(12)                                            # the same files, a new project
    indexer.mark_started(pid2)
    indexer.run_index(pid2)
    assert second.calls == 0 and indexer.read_status(pid2)["state"] == "ready"
    assert np.allclose(stored(pid)[0], stored(pid2)[0])


def test_index_the_rest_later_continues_where_it_stopped(monkeypatch):
    monkeypatch.setattr(config, "EMBED_BATCH", 8)
    monkeypatch.setattr(config, "EMBED_WORKERS", 1)

    class RunsOut(FakeLLM):
        def embed(self, texts, task_type):
            self.calls += 1
            if self.calls == 4:
                raise llm.LLMError("Gemini rate limit / free quota reached. Wait a few minutes and try again.", 429)
            return fake_vectors(texts)
    first = RunsOut()
    monkeypatch.setattr(llm, "get_llm", lambda: first)
    pid = make_project(20)
    indexer.mark_started(pid)
    indexer.run_index(pid)
    st = indexer.read_status(pid)
    assert st["state"] == "ready" and st["partial"] and st["chunk_count"] == 24 and st["total"] == 80
    assert first.calls == 4
    with db.connect() as conn:
        saved = conn.execute("SELECT COUNT(*) AS n FROM embed_cache").fetchone()["n"]
    assert saved == 3 * 8                                              # the three batches that worked are kept
    second = FakeLLM()
    monkeypatch.setattr(llm, "get_llm", lambda: second)
    indexer.mark_started(pid)                                          # "Index the rest" is allowed on a partly indexed project
    assert indexer.read_status(pid)["partial"] is False
    indexer.run_index(pid)
    st = indexer.read_status(pid)
    assert st["state"] == "ready" and not st["partial"] and st["chunk_count"] == st["total"] == 80
    assert second.calls == -(-(80 - saved) // 8)                       # only what was missing is sent now
    assert len(stored(pid)[0]) == 80


def test_the_cache_can_be_switched_off(monkeypatch):
    monkeypatch.setattr(config, "EMBED_CACHE", False)
    monkeypatch.setattr(config, "EMBED_BATCH", 50)
    one, two = FakeLLM(), FakeLLM()
    for fake in (one, two):
        monkeypatch.setattr(llm, "get_llm", lambda fake=fake: fake)
        pid = make_project(5)
        indexer.mark_started(pid)
        indexer.run_index(pid)
    assert one.calls > 0 and two.calls == one.calls


# ---------------- which quota was hit ----------------
def daily_error():
    return api_error(429, "You exceeded your current quota.", [
        {"@type": "type.googleapis.com/google.rpc.QuotaFailure",
         "violations": [{"quotaMetric": "generativelanguage.googleapis.com/embed_content_free_tier_requests",
                         "quotaId": "EmbedContentRequestsPerDayPerProjectPerModel-FreeTier", "quotaValue": "100"}]},
        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "59s"}])


def minute_error():
    return api_error(429, "You exceeded your current quota.", [
        {"@type": "type.googleapis.com/google.rpc.QuotaFailure",
         "violations": [{"quotaId": "EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier", "quotaValue": "100"}]},
        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "22s"}])


def test_the_error_says_which_quota_and_how_big():
    info = llm.quota_info(daily_error())
    assert info["id"].startswith("EmbedContentRequestsPerDay") and info["value"] == "100"
    assert llm.is_daily_quota(daily_error()) and not llm.is_daily_quota(minute_error())
    assert llm.quota_info(api_error(429, "nothing named")) == {}


def test_a_daily_limit_is_not_retried(monkeypatch):
    waits = []
    monkeypatch.setattr(llm.time, "sleep", waits.append)
    calls = {"n": 0}

    def always():
        calls["n"] += 1
        raise daily_error()
    with pytest.raises(llm.LLMError) as caught:
        llm._with_retry(always, waits=llm.EMBED_RETRY_WAITS, patient=True)
    assert calls["n"] == 1 and waits == []                              # no waiting: minutes cannot fix a daily limit
    assert caught.value.daily and "daily free limit" in str(caught.value)


def test_a_per_minute_limit_is_still_waited_out(monkeypatch):
    waits = []
    monkeypatch.setattr(llm.time, "sleep", waits.append)
    calls = {"n": 0}

    def twice():
        calls["n"] += 1
        if calls["n"] <= 2:
            raise minute_error()
        return "ok"
    assert llm._with_retry(twice, waits=llm.EMBED_RETRY_WAITS, patient=True) == "ok" and len(waits) == 2


# ---------------- learning from the 429, and cutting a batch that is too big ----------------
def tpm_error(limit="30000"):
    return api_error(429, "You exceeded your current quota.", [
        {"@type": "type.googleapis.com/google.rpc.QuotaFailure",
         "violations": [{"quotaId": "EmbedContentTokensPerMinutePerProjectPerModel-FreeTier", "quotaValue": limit}]},
        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "47s"}])


@pytest.fixture()
def fresh_pacer(monkeypatch):
    monkeypatch.setattr(llm, "embed_pacer", llm.Pacer(0, 0, sleep=lambda s: None))
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)
    return llm.embed_pacer


def test_the_pacer_learns_the_real_limit_from_the_error(fresh_pacer):
    llm._learn_limits(llm.quota_info(tpm_error("30000")))
    assert fresh_pacer.tokens_per_min == 18000                          # 60% of what Gemini says
    llm._learn_limits(llm.quota_info(tpm_error("10000")))
    assert fresh_pacer.tokens_per_min == 6000                           # a smaller limit lowers it further
    llm._learn_limits(llm.quota_info(tpm_error("100000")))
    assert fresh_pacer.tokens_per_min == 6000                           # never raised again by a bigger one
    llm._learn_limits({"id": "SomethingElse", "value": "5"})
    llm._learn_limits({})
    assert fresh_pacer.texts_per_min == 0


class FakeGeminiClient:
    """Stands in for google-genai: refuses any request of more than `max_texts` texts with a per-minute 429."""

    def __init__(self, max_texts):
        self.max_texts = max_texts
        self.sizes = []

    class Models:
        def __init__(self, outer):
            self.outer = outer

        def embed_content(self, model, contents, config):
            self.outer.sizes.append(len(contents))
            if len(contents) > self.outer.max_texts:
                raise tpm_error()
            from types import SimpleNamespace
            return SimpleNamespace(embeddings=[SimpleNamespace(values=[float(len(t)), 1.0, 0.0, 0.0]) for t in contents])

    @property
    def models(self):
        return FakeGeminiClient.Models(self)


def make_gemini(monkeypatch, max_texts):
    gem = llm.GeminiClient.__new__(llm.GeminiClient)
    gem.client = FakeGeminiClient(max_texts)
    return gem, gem.client


def test_a_batch_that_is_too_big_is_cut_in_halves_until_it_fits(fresh_pacer, monkeypatch):
    gem, fake = make_gemini(monkeypatch, max_texts=5)
    texts = [f"text number {i}" * (i + 1) for i in range(20)]
    out = gem.embed(texts, "RETRIEVAL_DOCUMENT")
    assert out.shape == (20, 4)                                         # every text got a vector ...
    raw = np.array([[len(t), 1, 0, 0] for t in texts], dtype=np.float32)
    raw /= np.linalg.norm(raw, axis=1, keepdims=True)
    assert np.allclose(out, raw, atol=1e-6)                             # ... in the right order
    assert max(s for s in fake.sizes if s <= 5) <= 5 and 20 in fake.sizes   # the full batch was tried first


def test_one_text_that_never_fits_is_an_error_not_an_endless_loop(fresh_pacer, monkeypatch):
    gem, fake = make_gemini(monkeypatch, max_texts=0)
    with pytest.raises(llm.LLMError):
        gem.embed(["only text"], "RETRIEVAL_DOCUMENT")
    assert len(fake.sizes) == len(llm.EMBED_RETRY_WAITS) + 1


def test_a_question_is_embedded_in_one_quick_call(fresh_pacer, monkeypatch):
    gem, fake = make_gemini(monkeypatch, max_texts=5)
    gem.embed(["what does this do?"], "RETRIEVAL_QUERY")
    assert fake.sizes == [1]
