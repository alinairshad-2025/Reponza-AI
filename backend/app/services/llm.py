"""Thin wrapper around the Gemini API (embeddings + JSON answers)."""
import logging
import re
import threading
import time
from collections import deque

import httpx
import numpy as np
from google import genai
from google.genai import errors, types

from app import config

log = logging.getLogger("reponza.llm")

RETRY_WAITS = [3, 10, 25]  # seconds, for rate-limit / temporary errors (kept short so the UI never hangs)
EMBED_RETRY_WAITS = [15, 30, 60, 60, 60]  # indexing runs in the background, so it can wait for the quota to refill
MAX_SERVER_WAIT = 90


class LLMError(Exception):
    """User-facing LLM problem (missing key, quota, wrong model...)."""

    def __init__(self, message: str, status_code: int = 502, daily: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.daily = daily          # True: the DAILY quota is used up, so waiting a few minutes cannot help


DAILY_QUOTA_MESSAGE = ("Gemini's daily free limit is used up. It refills around midnight Pacific time "
                       "(about 12-1 PM in Pakistan). Until then, no new code can be indexed.")


def quota_info(e) -> dict:
    """Which quota Gemini says was hit, e.g. {"id": "EmbedContentRequestsPerDay...", "value": "100"} (empty if it does not say)."""
    found: dict = {}

    def walk(x):
        if isinstance(x, dict):
            for key, name in (("quotaId", "id"), ("quotaMetric", "metric"), ("quotaValue", "value")):
                if key in x and name not in found:
                    found[name] = str(x[key])
            for v in x.values():
                walk(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                walk(v)
    walk(getattr(e, "details", None))
    return found


def is_daily_quota(e) -> bool:
    info = quota_info(e)
    text = f"{info.get('id', '')} {info.get('metric', '')} {getattr(e, 'message', '')}".lower()
    return "perday" in text or "per day" in text or "daily" in text


def _friendly(e: errors.APIError) -> LLMError:
    if e.code == 429:
        return LLMError(
            "Gemini rate limit / free quota reached. Wait a few minutes and try again.", 429
        )
    if e.code in (400, 401, 403) and "API key" in str(e.message):
        return LLMError("Gemini rejected the API key. Check GEMINI_API_KEY in backend/.env.", 502)
    if e.code == 404:
        return LLMError(
            f"Gemini model not found. Check GEMINI_CHAT_MODEL / GEMINI_EMBED_MODEL in backend/.env ({e.message}).",
            502,
        )
    return LLMError(f"Gemini error {e.code}: {e.message}", 502)


def retry_delay_seconds(e: errors.APIError) -> float | None:
    """How long Gemini says to wait ("Please retry in 12.5s" / retryDelay: "12s"), if it says."""
    text = f"{getattr(e, 'message', '')} {getattr(e, 'details', '')}"
    m = re.search(r"retry in ([0-9.]+)\s*s", text, re.I) or re.search(r"retryDelay['\"]?\s*:\s*['\"]?([0-9.]+)\s*s", text, re.I)
    return float(m.group(1)) if m else None


class Pacer:
    """Keeps the number of texts and (estimated) tokens sent per minute under a limit, by waiting before a batch.
    Safe to use from several threads: every caller reserves its own time slot."""

    def __init__(self, texts_per_min: int, tokens_per_min: int, clock=time.monotonic, sleep=time.sleep):
        self.texts_per_min, self.tokens_per_min = texts_per_min, tokens_per_min
        self._clock, self._sleep = clock, sleep
        self._lock = threading.Lock()
        self._sent: deque[tuple[float, int, int]] = deque()      # (time, texts, tokens)

    def acquire(self, texts: int, tokens: int) -> float:
        """Wait until this batch fits. Returns the seconds waited."""
        if not self.texts_per_min and not self.tokens_per_min:
            return 0.0
        with self._lock:
            now = self._clock()
            while self._sent and self._sent[0][0] <= now - 60:
                self._sent.popleft()
            max_texts = max(self.texts_per_min, texts) if self.texts_per_min else None
            max_tokens = max(self.tokens_per_min, tokens) if self.tokens_per_min else None
            used_texts = sum(s[1] for s in self._sent)
            used_tokens = sum(s[2] for s in self._sent)
            start = now
            for t, n, k in self._sent:                         # oldest first: wait for old batches to leave the window
                over_texts = max_texts is not None and used_texts + texts > max_texts
                over_tokens = max_tokens is not None and used_tokens + tokens > max_tokens
                if not (over_texts or over_tokens):
                    break
                start = max(start, t + 60)
                used_texts, used_tokens = used_texts - n, used_tokens - k
            self._sent.append((start, texts, tokens))
            wait = start - now
        if wait > 0:
            log.info("Pacing: waiting %.0fs so Gemini's per-minute embedding limit is not hit", wait)
            self._sleep(wait)
        return max(wait, 0.0)


embed_pacer = Pacer(config.EMBED_TEXTS_PER_MIN, config.EMBED_TOKENS_PER_MIN)


def _learn_limits(info: dict) -> None:
    """Gemini names the quota that was hit and its size (e.g. "...TokensPerMinute..., limit 30000").
    Stay well under it from now on, whatever the settings say."""
    try:
        value = int(float(info.get("value", "")))
    except ValueError:
        return
    name = info.get("id", "").lower()
    if "tokensperminute" in name:
        safe = int(value * 0.6)
        if embed_pacer.tokens_per_min == 0 or safe < embed_pacer.tokens_per_min:
            embed_pacer.tokens_per_min = safe
            log.info("Learned from Gemini: keeping embedding tokens under %d per minute", safe)
    elif "requestsperminute" in name:
        safe = int(value * 0.8)
        if embed_pacer.texts_per_min == 0 or safe < embed_pacer.texts_per_min:
            embed_pacer.texts_per_min = safe
            log.info("Learned from Gemini: keeping embedding texts under %d per minute", safe)


def _with_retry(fn, waits=None, patient=False):
    waits = waits or RETRY_WAITS
    for attempt in range(len(waits) + 1):
        try:
            return fn()
        except httpx.TimeoutException:
            raise LLMError(
                f"Gemini did not respond within {config.GEMINI_TIMEOUT_SEC}s. "
                "Try again, or switch GEMINI_CHAT_MODEL to a lighter model (e.g. gemini-3.5-flash-lite).",
                504,
            )
        except errors.APIError as e:
            retryable = e.code in (429, 500, 503, 504)
            if retryable and attempt < len(waits):
                wait = waits[attempt]
                if patient and e.code == 429:                      # trust what Gemini says, within reason
                    said = retry_delay_seconds(e)
                    if said:
                        wait = min(max(wait, said + 1), MAX_SERVER_WAIT)
                if e.code == 429 and is_daily_quota(e):            # waiting minutes cannot fix a daily limit
                    info = quota_info(e)
                    log.warning("Gemini DAILY quota reached (%s, limit %s): not retrying", info.get("id"), info.get("value"))
                    raise LLMError(DAILY_QUOTA_MESSAGE, 429, daily=True)
                if e.code == 429:
                    info = quota_info(e)
                    _learn_limits(info)
                    log.warning("Gemini error 429 (%s, limit %s) - retry %d in %ss",
                                info.get("id", "quota not named"), info.get("value", "?"), attempt + 1, round(wait))
                else:
                    log.warning("Gemini error %s (%s) - retry %d in %ss", e.code, e.status, attempt + 1, round(wait))
                time.sleep(wait)
                continue
            raise _friendly(e)


class GeminiClient:
    def __init__(self):
        if not config.GEMINI_API_KEY:
            raise LLMError("GEMINI_API_KEY is not set. Add it to backend/.env and restart the server.", 500)
        self.client = genai.Client(
            api_key=config.GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=config.GEMINI_TIMEOUT_SEC * 1000),
        )

    def embed(self, texts: list[str], task_type: str) -> np.ndarray:
        """task_type: RETRIEVAL_DOCUMENT (for chunks) or RETRIEVAL_QUERY (for questions)."""
        if task_type == "RETRIEVAL_DOCUMENT":                      # indexing: stay inside the quota and be patient
            values = self._embed_documents(texts)
        else:                                                      # one question: answer quickly or say so
            values = [e.values for e in _with_retry(lambda: self._embed_call(texts, task_type)).embeddings]
        mat = np.array(values, dtype=np.float32)
        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        return mat / np.clip(norms, 1e-9, None)  # L2-normalise -> dot product = cosine

    def _embed_call(self, texts: list[str], task_type: str):
        return self.client.models.embed_content(
            model=config.GEMINI_EMBED_MODEL,
            contents=texts,
            config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=config.EMBED_DIM),
        )

    def _embed_documents(self, texts: list[str]) -> list:
        """Embed chunks while staying inside the per-minute quota. A batch that still hits the limit after a
        couple of waits is cut in two and each half is sent on its own (a batch can be too big for the limit)."""
        embed_pacer.acquire(len(texts), sum(len(t) for t in texts) // 3)   # code has ~3 characters per token
        waits = EMBED_RETRY_WAITS if len(texts) == 1 else EMBED_RETRY_WAITS[:2]
        try:
            resp = _with_retry(lambda: self._embed_call(texts, "RETRIEVAL_DOCUMENT"), waits=waits, patient=True)
            return [e.values for e in resp.embeddings]
        except LLMError as e:
            if e.status_code == 429 and not e.daily and len(texts) > 1:
                mid = len(texts) // 2
                log.warning("Still over Gemini's limit with %d texts at once: sending %d and %d separately", len(texts), mid, len(texts) - mid)
                return self._embed_documents(texts[:mid]) + self._embed_documents(texts[mid:])
            raise

    def generate_json(self, system: str, prompt: str, schema) -> str:
        def build(with_thinking: bool):
            kwargs = dict(
                system_instruction=system,
                response_mime_type="application/json",
                response_schema=schema,
                temperature=0.2,
            )
            if with_thinking and config.GEMINI_THINKING_LEVEL:
                kwargs["thinking_config"] = types.ThinkingConfig(
                    thinking_level=config.GEMINI_THINKING_LEVEL.upper()
                )
            return types.GenerateContentConfig(**kwargs)

        def call(with_thinking: bool):
            return self.client.models.generate_content(
                model=config.GEMINI_CHAT_MODEL, contents=prompt, config=build(with_thinking)
            )

        try:
            t0 = time.time()
            resp = _with_retry(lambda: call(True))
            log.info("Gemini answer generated in %.1fs", time.time() - t0)
        except LLMError as e:
            # Some models do not accept thinking_level; retry once without it.
            if config.GEMINI_THINKING_LEVEL and "thinking" in str(e).lower():
                resp = _with_retry(lambda: call(False))
            else:
                raise
        if not resp.text:
            raise LLMError("Gemini returned an empty answer (it may have been blocked). Try rephrasing.")
        return resp.text

    def generate_text(self, prompt: str) -> str:
        resp = _with_retry(
            lambda: self.client.models.generate_content(
                model=config.GEMINI_CHAT_MODEL, contents=prompt
            )
        )
        return resp.text or ""


_client: GeminiClient | None = None


def get_llm() -> GeminiClient:
    global _client
    if _client is None:
        _client = GeminiClient()
    return _client
