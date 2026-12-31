"""Free Text-to-Speech (TTS) synthesis using edge-tts / gTTS with optional OGG Opus conversion."""

import asyncio
import logging
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.config import Settings

logger = logging.getLogger(__name__)

MARKDOWN_CLEAN_RE = re.compile(r"[*_`#>]+")


@dataclass
class SynthesisResult:
    """Generated audio output."""

    audio_bytes: bytes
    mime_type: str
    extension: str
    provider: str


def resolve_tts_provider(settings: Settings) -> str:
    """Resolve the active free TTS provider."""
    if settings.tts_provider != "auto":
        return settings.tts_provider
    return "edge_tts"


def clean_text_for_speech(text: str) -> str:
    """Strip markdown punctuation and extra line breaks for natural voice output."""
    cleaned = MARKDOWN_CLEAN_RE.sub("", text)
    cleaned = cleaned.replace("•", ", ")
    cleaned = re.sub(r"\n{2,}", ". ", cleaned)
    cleaned = cleaned.replace("\n", ", ")
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned[:1500]


async def synthesize_speech(
    text: str,
    settings: Settings,
    prefer_ogg: bool = False,
) -> SynthesisResult:
    """Synthesize spoken audio for the given text."""
    spoken_text = clean_text_for_speech(text)
    provider = resolve_tts_provider(settings)

    if provider == "mock":
        return SynthesisResult(
            audio_bytes=b"ID3MOCKAUDIO",
            mime_type="audio/mpeg",
            extension="mp3",
            provider="mock",
        )

    mp3_bytes: bytes
    used_provider: str

    if provider == "edge_tts":
        try:
            mp3_bytes = await _synthesize_edge_tts(spoken_text, settings)
            used_provider = "edge_tts"
        except Exception as exc:
            logger.warning("edge-tts failed (%s); falling back to gTTS.", exc)
            mp3_bytes = await _synthesize_gtts(spoken_text)
            used_provider = "gtts"
    else:
        mp3_bytes = await _synthesize_gtts(spoken_text)
        used_provider = "gtts"

    # WhatsApp displays OGG/Opus natively as voice notes with waveform when ffmpeg is available.
    if prefer_ogg and shutil.which("ffmpeg"):
        try:
            ogg_bytes = await asyncio.to_thread(_convert_mp3_to_ogg_opus, mp3_bytes)
            return SynthesisResult(
                audio_bytes=ogg_bytes,
                mime_type="audio/ogg; codecs=opus",
                extension="ogg",
                provider=used_provider,
            )
        except Exception as exc:
            logger.warning("ffmpeg OGG conversion failed (%s); returning MP3.", exc)

    return SynthesisResult(
        audio_bytes=mp3_bytes,
        mime_type="audio/mpeg",
        extension="mp3",
        provider=used_provider,
    )


async def _synthesize_edge_tts(text: str, settings: Settings) -> bytes:
    import edge_tts

    communicate = edge_tts.Communicate(
        text=text,
        voice=settings.edge_tts_voice,
        rate=settings.edge_tts_rate,
    )
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            chunks.append(chunk["data"])
    audio_bytes = b"".join(chunks)
    if not audio_bytes:
        raise RuntimeError("edge-tts returned empty audio stream")
    return audio_bytes


async def _synthesize_gtts(text: str) -> bytes:
    from gtts import gTTS

    def _run() -> bytes:
        with tempfile.NamedTemporaryFile(suffix=".mp3") as tmp:
            tts = gTTS(text=text, lang="hi", slow=False)
            tts.save(tmp.name)
            return Path(tmp.name).read_bytes()

    return await asyncio.to_thread(_run)


def _convert_mp3_to_ogg_opus(mp3_bytes: bytes) -> bytes:
    with tempfile.TemporaryDirectory() as tmpdir:
        src = Path(tmpdir) / "input.mp3"
        dst = Path(tmpdir) / "output.ogg"
        src.write_bytes(mp3_bytes)
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(src),
                "-c:a",
                "libopus",
                "-b:a",
                "32k",
                "-ac",
                "1",
                "-ar",
                "24000",
                str(dst),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return dst.read_bytes()
