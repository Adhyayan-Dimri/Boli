"""Free Speech-to-Text (STT) providers for Garhwali, Kumaoni, and Hindi."""

import asyncio
import io
import logging
from dataclasses import dataclass

import httpx

from app.config import Settings

logger = logging.getLogger(__name__)

# Devanagari prompt primes Whisper for Uttarakhand dialect vocabulary.
WHISPER_UTTARAKHAND_PROMPT = (
    "गढ़वाली, कुमाऊँनी, हिन्दी, उत्तराखंड, पैलाग, भलो छ, कख, कतु, "
    "मडुआ, झंगोरा, घस्यारी, नंदा गौरा, चार धाम, बद्रीनाथ, केदारनाथ, नौला।"
)


@dataclass
class TranscriptionResult:
    """Output from an STT provider."""

    text: str
    provider: str
    language: str = "hi"


def resolve_stt_provider(settings: Settings) -> str:
    """Choose the active STT provider based on configuration and available keys."""
    if settings.stt_provider != "auto":
        return settings.stt_provider
    if settings.groq_api_key:
        return "groq"
    if settings.hf_api_token:
        return "huggingface"
    try:
        import faster_whisper  # noqa: F401

        return "faster_whisper"
    except ImportError:
        return "mock"


async def transcribe_audio(
    audio_bytes: bytes,
    filename: str,
    mime_type: str,
    settings: Settings,
) -> TranscriptionResult:
    """Transcribe voice audio into text using the configured free STT provider."""
    provider = resolve_stt_provider(settings)

    if provider == "groq":
        return await _transcribe_groq(audio_bytes, filename, mime_type, settings)
    if provider == "huggingface":
        return await _transcribe_huggingface(audio_bytes, settings)
    if provider == "faster_whisper":
        return await _transcribe_faster_whisper(audio_bytes, settings)
    return TranscriptionResult(
        text="पैलाग, उत्तराखंड की सरकारी योजनाओं के बारे में बताइए।",
        provider="mock",
        language="hi",
    )


async def _transcribe_groq(
    audio_bytes: bytes,
    filename: str,
    mime_type: str,
    settings: Settings,
) -> TranscriptionResult:
    if not settings.groq_api_key:
        raise ValueError("GROQ_API_KEY is required when STT_PROVIDER=groq")

    url = "https://api.groq.com/openai/v1/audio/transcriptions"
    headers = {"Authorization": f"Bearer {settings.groq_api_key}"}
    files = {"file": (filename or "voice.ogg", audio_bytes, mime_type or "audio/ogg")}
    data = {
        "model": settings.groq_stt_model,
        "language": "hi",
        "prompt": WHISPER_UTTARAKHAND_PROMPT,
        "response_format": "json",
    }

    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(url, headers=headers, files=files, data=data)
        resp.raise_for_status()
        payload = resp.json()

    text = (payload.get("text") or "").strip()
    return TranscriptionResult(text=text, provider="groq", language="hi")


async def _transcribe_huggingface(
    audio_bytes: bytes,
    settings: Settings,
) -> TranscriptionResult:
    if not settings.hf_api_token:
        raise ValueError("HF_API_TOKEN is required when STT_PROVIDER=huggingface")

    url = f"https://router.huggingface.co/hf-inference/models/{settings.hf_stt_model}"
    headers = {"Authorization": f"Bearer {settings.hf_api_token}"}

    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, headers=headers, content=audio_bytes)
        resp.raise_for_status()
        payload = resp.json()

    text = ""
    if isinstance(payload, dict):
        text = (payload.get("text") or "").strip()
    return TranscriptionResult(text=text, provider="huggingface", language="hi")


async def _transcribe_faster_whisper(
    audio_bytes: bytes,
    settings: Settings,
) -> TranscriptionResult:
    def _run() -> str:
        from faster_whisper import WhisperModel

        model = WhisperModel(settings.whisper_local_model, device="cpu", compute_type="int8")
        segments, _ = model.transcribe(
            io.BytesIO(audio_bytes),
            language="hi",
            initial_prompt=WHISPER_UTTARAKHAND_PROMPT,
            vad_filter=True,
        )
        return " ".join(seg.text.strip() for seg in segments).strip()

    text = await asyncio.to_thread(_run)
    return TranscriptionResult(text=text, provider="faster_whisper", language="hi")
