"""
LLM configuration for Synergy AI agents — loads .env automatically.

Backend selection — automatic, based on environment variables:
──────────────────────────────────────────────────────────────
  WATSONX_API_KEY set   →  IBM watsonx.ai  (Granite models)   ← competition target
  GROQ_API_KEY set      →  Groq            (Llama 3 models)   ← free fallback
  Neither set           →  ImportError with a clear message

Implementation note
───────────────────
All agents use CrewAI's **native** `LLM` class (LiteLLM-backed).
Earlier revisions passed LangChain client objects (`WatsonxLLM`,
`ChatGroq`) into `Agent(llm=...)`, but CrewAI's pydantic schema only
accepts its own BaseLLM or a model string — the pipeline would fail at
agent construction time. The native LLM class routes to watsonx and
Groq through LiteLLM provider prefixes:

    "watsonx/<model_id>"   → IBM watsonx.ai   (env: WATSONX_APIKEY,
                                               WATSONX_PROJECT_ID,
                                               WATSONX_URL)
    "groq/<model_id>"      → Groq             (api_key=…)

Environment variables
────────────────────
  IBM watsonx (primary):
    WATSONX_API_KEY      — IBM Cloud API key
    WATSONX_PROJECT_ID   — watsonx.ai project ID
    WATSONX_URL          — endpoint (defaults to Dallas us-south)

  Groq (fallback):
    GROQ_API_KEY         — from console.groq.com (free, no credit card)

Model mapping
────────────
  Role        watsonx (IBM)                  Groq fallback
  ─────────   ────────────────────────────   ──────────────────────
  Gateway     ibm/granite-4-h-small          llama3-8b-8192
  Sentinel    ibm/granite-4-h-small          llama3-8b-8192
  Tutor       meta-llama/llama-3-3-70b…      llama3-70b-8192
"""

from __future__ import annotations

import os
import logging
import time
from pathlib import Path

from crewai import LLM
from dotenv import load_dotenv

# Load .env from the project root (two levels up from this file:
# agents/llm_config.py → agents/ → project root)
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

logger = logging.getLogger(__name__)

# Backoff schedule for provider rate-limit errors (the free Groq tier is
# aggressively throttled; watsonx occasionally returns transient 429s).
_RATE_LIMIT_RETRIES = 4
_RATE_LIMIT_BACKOFF_SECONDS = (8.0, 20.0, 40.0, 60.0)
# Minimum spacing between provider calls — sequential crews fire their
# agents back-to-back, which bursts past small tokens-per-minute windows.
_MIN_CALL_INTERVAL_SECONDS = 4.0

# Module-level (NOT a class attribute): ProviderCompatLLM inherits from a
# pydantic model, which would turn an annotated class attribute into a
# ModelPrivateAttr and break arithmetic on it.
_last_call_monotonic: float = 0.0


class ProviderCompatLLM(LLM):
    """
    CrewAI LLM with three compatibility shims for LiteLLM-backed providers:

    1. Cache-breakpoint stripping — CrewAI 1.15 marks stable message
       prefixes with a ``cache_breakpoint`` flag that its native provider
       adapters translate or strip, but the LiteLLM fallback path forwards
       it verbatim, which Groq rejects with HTTP 400 ("property
       'cache_breakpoint' is unsupported"). No released LiteLLM version
       both handles the key and still imports on Python 3.10, so we strip
       the internal marker ourselves before dispatching.

    2. Call spacing + rate-limit backoff — sequential crews fire several
       large prompts within seconds; free-tier tokens-per-minute ceilings
       respond with 429s (retried on an escalating schedule) and
       occasionally with silently-empty completions (also retried).

    3. Empty-response guard — a completion with no usable text is treated
       as transient and retried like a rate limit instead of poisoning
       downstream JSON parsers.
    """

    _last_call_monotonic: float = 0.0

    def call(
        self,
        messages,
        tools=None,
        callbacks=None,
        available_functions=None,
        from_task=None,
        from_agent=None,
        response_model=None,
    ):
        for message in messages or []:
            if isinstance(message, dict):
                message.pop("cache_breakpoint", None)

        total_attempts = _RATE_LIMIT_RETRIES + 1
        result = None

        for attempt in range(total_attempts):
            # Space out provider calls to stay under tokens-per-minute caps.
            global _last_call_monotonic
            elapsed = time.monotonic() - _last_call_monotonic
            wait = _MIN_CALL_INTERVAL_SECONDS - elapsed
            if wait > 0:
                time.sleep(wait)

            try:
                result = super().call(
                    messages,
                    tools=tools,
                    callbacks=callbacks,
                    available_functions=available_functions,
                    from_task=from_task,
                    from_agent=from_agent,
                    response_model=response_model,
                )
            except Exception as exc:  # noqa: BLE001 — retried or re-raised
                rate_limited = "RateLimit" in type(exc).__name__
                if rate_limited and attempt < total_attempts - 1:
                    delay = _RATE_LIMIT_BACKOFF_SECONDS[attempt]
                    logger.warning(
                        "LLM rate limited (attempt %d/%d) — backing off %.0fs",
                        attempt + 1, total_attempts, delay,
                    )
                    time.sleep(delay)
                    continue
                raise

            _last_call_monotonic = time.monotonic()

            if isinstance(result, str) and result.strip():
                return result

            if attempt < total_attempts - 1:
                delay = _RATE_LIMIT_BACKOFF_SECONDS[attempt]
                logger.warning(
                    "Empty LLM completion (attempt %d/%d) — retrying in %.0fs",
                    attempt + 1, total_attempts, delay,
                )
                time.sleep(delay)

        # All attempts exhausted with unusable output — hand back whatever
        # we have so upstream error handling sees a consistent shape.
        return result

# ---------------------------------------------------------------------------
# Detect which backend is available
# ---------------------------------------------------------------------------

_WATSONX_API_KEY: str = os.environ.get("WATSONX_API_KEY", "")
_GROQ_API_KEY: str = os.environ.get("GROQ_API_KEY", "")

# Auto-detection order: watsonx first (competition target), Groq fallback.
# Set LLM_BACKEND=watsonx|groq in .env to force one explicitly.
#
# NOTE: a missing provider must NOT crash the whole application at import
# time — Django admin/telemetry/assignments must survive without keys.
# The error is raised lazily from get_llm() when an agent is actually built.
_forced = os.environ.get("LLM_BACKEND", "").strip().lower()
if _forced in ("watsonx", "groq"):
    _BACKEND: str | None = _forced
elif _WATSONX_API_KEY:
    _BACKEND = "watsonx"
elif _GROQ_API_KEY:
    _BACKEND = "groq"
else:
    _BACKEND = None

logger.info("LLM backend: %s", _BACKEND)

# ---------------------------------------------------------------------------
# Model IDs
# ---------------------------------------------------------------------------
#
#   Gateway + Sentinel → ibm/granite-4-h-small
#     Fast, efficient instruction model — ideal for routing and rule-based
#     classification tasks that need deterministic, low-latency output.
#
#   Tutor              → meta-llama/llama-3-3-70b-instruct
#     Highest-quality conversational model available in the environment.
#     Used for the Socratic tutoring responses that need nuance and depth.

WATSONX_INSTRUCT_MODEL_ID = "ibm/granite-4-h-small"             # Gateway + Sentinel
WATSONX_CHAT_MODEL_ID = "meta-llama/llama-3-3-70b-instruct"     # Tutor

GROQ_FAST_MODEL_ID = "groq/openai/gpt-oss-20b"                  # Gateway + Sentinel
GROQ_SMART_MODEL_ID = "groq/openai/gpt-oss-120b"                # Tutor

# ---------------------------------------------------------------------------
# Unified factory — callers never need to know which backend is active
# ---------------------------------------------------------------------------

def _make_llm(
    *,
    model_id: str = "",
    watsonx_model_id: str = "",
    groq_model_id: str = "",
    temperature: float = 0.0,
    max_tokens: int,
) -> LLM:
    """
    Return a CrewAI-native LLM instance for the configured backend.

    Accepts either a direct model_id or per-backend IDs (watsonx/groq).
    Keyword-only to prevent accidental positional argument confusion.
    Greedy decoding is expressed as temperature=0 (LiteLLM has no
    cross-provider "decoding_method" switch).

    On Groq, `reasoning_effort="low"` caps the gpt-oss models' internal
    analysis channel — without it the reasoning phase alone can exhaust
    max_tokens and the final content comes back empty.
    """
    if _BACKEND == "watsonx":
        # LiteLLM reads these standard variable names for the watsonx
        # provider; mirror our .env names onto them so no extra config
        # is required.
        os.environ.setdefault("WATSONX_APIKEY", _WATSONX_API_KEY)
        os.environ["WATSONX_PROJECT_ID"] = os.environ.get(
            "WATSONX_PROJECT_ID", ""
        )
        if os.environ.get("WATSONX_URL"):
            # LiteLLM expects WATSONX_URL as the base endpoint without a
            # trailing path segment; pass through verbatim when provided.
            os.environ.setdefault("WATSONX_URL", os.environ["WATSONX_URL"])

        return ProviderCompatLLM(
            model=f"watsonx/{watsonx_model_id or model_id}",
            temperature=temperature,
            max_tokens=max_tokens,
        )

    return ProviderCompatLLM(
        model=(groq_model_id or model_id),  # carries the "groq/" prefix
        api_key=_GROQ_API_KEY,
        temperature=temperature,
        max_tokens=max_tokens,
        reasoning_effort="low",
    )


# ---------------------------------------------------------------------------
# Lazy LLM registry — imported by agent_definitions.py
# ---------------------------------------------------------------------------
# Instances are built on first use (per worker process) instead of at module
# import, so the app boots cleanly even without provider keys configured.

_llm_cache: dict[str, LLM] = {}

_LLM_SPECS = {
    # Gateway: fast, deterministic routing — minimal token budget.
    "gateway": dict(
        watsonx_model_id=WATSONX_INSTRUCT_MODEL_ID,
        groq_model_id=GROQ_FAST_MODEL_ID,
        temperature=0.0,
        max_tokens=512,
    ),
    # Sentinel: rule-based classification — must be deterministic.
    "sentinel": dict(
        watsonx_model_id=WATSONX_INSTRUCT_MODEL_ID,
        groq_model_id=GROQ_FAST_MODEL_ID,
        temperature=0.0,
        max_tokens=1024,
    ),
    # Socratic Tutor: nuanced educational dialogue — higher budget,
    # slight temperature for varied but coherent phrasing.
    "tutor": dict(
        watsonx_model_id=WATSONX_CHAT_MODEL_ID,
        groq_model_id=GROQ_SMART_MODEL_ID,
        temperature=0.4,
        max_tokens=2048,
    ),
}


def get_llm(role: str) -> LLM:
    """
    Return a cached LLM instance for 'gateway' | 'sentinel' | 'tutor'.

    Raises a clear ImportError only when an agent is actually needed and
    no provider is configured — never at application boot.
    """
    if _BACKEND is None:
        raise ImportError(
            "\n\nNo LLM backend configured. Set one of:\n"
            "  WATSONX_API_KEY=...   (IBM watsonx — primary)\n"
            "  GROQ_API_KEY=...      (Groq — free fallback, console.groq.com)\n"
            "in backend/.env or the container environment."
        )
    if role not in _LLM_SPECS:
        raise ValueError(f"Unknown LLM role '{role}'.")
    if role not in _llm_cache:
        spec = _LLM_SPECS[role]
        _llm_cache[role] = _make_llm(**spec)
    return _llm_cache[role]
