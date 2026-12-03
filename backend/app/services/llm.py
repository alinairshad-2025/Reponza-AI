"""Thin wrapper around the Gemini API (embeddings + JSON answers)."""
import logging
import time

import httpx
import numpy as np
from google import genai
from google.genai import errors, types

from app import config

log = logging.getLogger("reponza.llm")

RETRY_WAITS = [3, 10, 25]  # seconds, for rate-limit / temporary errors (kept short so the UI never hangs)


class LLMError(Exception):
    """User-facing LLM problem (missing key, quota, wrong model...)."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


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


def _with_retry(fn):
    for attempt in range(len(RETRY_WAITS) + 1):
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
            if retryable and attempt < len(RETRY_WAITS):
                wait = RETRY_WAITS[attempt]
                log.warning("Gemini error %s (%s) - retry %d in %ss", e.code, e.status, attempt + 1, wait)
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
        def call():
            return self.client.models.embed_content(
                model=config.GEMINI_EMBED_MODEL,
                contents=texts,
                config=types.EmbedContentConfig(
                    task_type=task_type, output_dimensionality=config.EMBED_DIM
                ),
            )
        resp = _with_retry(call)
        mat = np.array([e.values for e in resp.embeddings], dtype=np.float32)
        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        return mat / np.clip(norms, 1e-9, None)  # L2-normalise -> dot product = cosine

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
