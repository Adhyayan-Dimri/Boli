"""Tests for automatic free LLM provider failover and priority order."""

import httpx
import pytest

from app.config import Settings
from app.services.dialect import detect_dialect
from app.services.llm import _candidate_providers, generate_reply


def test_auto_provider_priority_order():
    settings = Settings(
        llm_provider="auto",
        groq_api_key="g-key",
        openrouter_api_key="or-key",
        gemini_api_key="gem-key",
        ollama_base_url="http://ollama:11434",
    )
    assert _candidate_providers(settings) == [
        "groq",
        "openrouter",
        "gemini",
        "ollama",
        "fallback",
    ]


@pytest.mark.asyncio
async def test_failover_when_primary_provider_hits_quota(monkeypatch):
    settings = Settings(
        llm_provider="auto",
        groq_api_key="g-key",
        openrouter_api_key="or-key",
        gemini_api_key="",
    )
    analysis = detect_dialect("मडुआ की खेती बताइए")

    async def fail_groq_then_succeed_openrouter(*, url, api_key, model, messages, provider_name):
        if provider_name == "groq":
            raise httpx.HTTPStatusError(
                "429 Too Many Requests",
                request=httpx.Request("POST", url),
                response=httpx.Response(429),
            )
        from app.services.llm import LLMResult

        return LLMResult(text="मडुआ उत्तराखंड की प्रमुख पहाड़ी फसल है।", provider=provider_name)

    monkeypatch.setattr("app.services.llm._call_openai_compatible", fail_groq_then_succeed_openrouter)

    result = await generate_reply(
        user_message="मडुआ की खेती बताइए",
        dialect_analysis=analysis,
        hits=[],
        history=[],
        settings=settings,
    )
    assert result.provider == "openrouter"
    assert "मडुआ" in result.text
