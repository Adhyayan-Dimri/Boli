"""Main BOLI assistant orchestrator combining STT, Dialect, RAG, LLM, Memory, and TTS."""

import logging
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from app.config import Settings
from app.models.schemas import AssistantReply, DialectAnalysis, DialectCode
from app.services.dialect import detect_dialect
from app.services.llm import generate_reply, resolve_llm_provider
from app.services.memory import MemoryStore
from app.services.rag import KnowledgeBase
from app.services.stt import resolve_stt_provider, transcribe_audio
from app.services.tts import SynthesisResult, resolve_tts_provider, synthesize_speech

logger = logging.getLogger(__name__)

DIALECT_LABELS: dict[DialectCode, str] = {
    "garhwali": "गढ़वाली (Garhwali)",
    "kumaoni": "कुमाऊँनी (Kumaoni)",
    "hindi": "हिन्दी (Hindi)",
    "hinglish": "हिन्दी / बोलचाल (Hinglish)",
    "english": "English",
}


@dataclass
class PipelineOutput:
    """Internal output containing both API response and optional raw audio bytes."""

    reply: AssistantReply
    audio: Optional[SynthesisResult] = None


class BoliAssistant:
    """Coordinates BOLI's end-to-end multilingual voice and text workflow."""

    def __init__(self, settings: Settings, audio_dir: Optional[Path] = None) -> None:
        self.settings = settings
        self.kb = KnowledgeBase(settings.knowledge_base_file)
        self.memory = MemoryStore(settings.database_file)
        self.audio_dir = audio_dir or Path("tmp_audio")
        self.audio_dir.mkdir(parents=True, exist_ok=True)
        # Ephemeral history kept strictly in RAM for temporary chats (never persisted to SQLite).
        self._ephemeral_history: dict[str, list[dict[str, str]]] = {}
        self._ephemeral_dialect: dict[str, str] = {}

    def active_providers(self) -> dict[str, str]:
        return {
            "stt": resolve_stt_provider(self.settings),
            "llm": resolve_llm_provider(self.settings),
            "tts": resolve_tts_provider(self.settings),
        }

    async def process_text(
        self,
        text: str,
        user_id: str,
        account_id: Optional[str] = None,
        temporary: bool = False,
        preferred_dialect: Optional[DialectCode] = None,
        include_audio: bool = True,
        prefer_ogg: bool = False,
        stt_provider_override: Optional[str] = None,
    ) -> PipelineOutput:
        """Process a user text query through dialect analysis, RAG, LLM, memory, and TTS."""
        cleaned = text.strip()

        if cleaned.lower() in {"/reset", "reset", "नया शुरू"}:
            if temporary:
                self._ephemeral_history.pop(user_id, None)
            else:
                self.memory.clear_history(user_id)
                self.memory.set_preferred_dialect(user_id, None)
            cleaned = "नमस्कार, शुरू से मदद करें।"

        analysis = detect_dialect(cleaned)

        saved_pref = None if temporary else self.memory.get_preferred_dialect(user_id)
        chosen_dialect = preferred_dialect or (
            saved_pref if saved_pref in DIALECT_LABELS and len(cleaned.split()) <= 2 else None
        )
        if preferred_dialect and not temporary:
            self.memory.set_preferred_dialect(user_id, preferred_dialect)
        if chosen_dialect and chosen_dialect != analysis.dialect:
            analysis = DialectAnalysis(
                dialect=chosen_dialect,
                confidence=analysis.confidence,
                matched_markers=analysis.matched_markers,
                normalized_query=analysis.normalized_query,
                response_language_label=DIALECT_LABELS[chosen_dialect],
            )

        hits = self.kb.search(analysis.normalized_query, top_k=2)
        if temporary:
            history = self._ephemeral_history.get(user_id, [])[-(self.settings.max_history_turns * 2):]
            prev_dialect = self._ephemeral_dialect.get(user_id)
        else:
            history = self.memory.get_history(user_id, max_turns=self.settings.max_history_turns)
            prev_dialect = self.memory.get_last_dialect(user_id)

        dialect_switched = bool(prev_dialect and prev_dialect != analysis.dialect)

        llm_result = await generate_reply(
            user_message=cleaned,
            dialect_analysis=analysis,
            hits=hits,
            history=history,
            settings=self.settings,
            dialect_switched=dialect_switched,
        )

        sources = [
            {
                "id": h.document.id,
                "title": h.document.title_hi,
                "category": h.document.category,
            }
            for h in hits
        ]

        if temporary:
            turns = self._ephemeral_history.setdefault(user_id, [])
            turns.append({"role": "user", "content": cleaned})
            turns.append({"role": "assistant", "content": llm_result.text})
            self._ephemeral_dialect[user_id] = analysis.dialect
            if len(turns) > self.settings.max_history_turns * 2:
                self._ephemeral_history[user_id] = turns[-(self.settings.max_history_turns * 2):]
            if len(self._ephemeral_history) > 100:
                oldest_key = next(iter(self._ephemeral_history))
                self._ephemeral_history.pop(oldest_key, None)
        else:
            self.memory.add_turn(user_id, "user", cleaned, analysis.dialect)
            self.memory.add_turn(user_id, "assistant", llm_result.text, analysis.dialect)
            if account_id:
                self.memory.save_session_exchange(
                    account_id=account_id,
                    session_id=user_id,
                    user_text=cleaned,
                    assistant_text=llm_result.text,
                    dialect=analysis.dialect,
                    dialect_label=analysis.response_language_label,
                    is_voice=bool(stt_provider_override),
                    sources=sources,
                )

        audio_result: Optional[SynthesisResult] = None
        audio_url: Optional[str] = None
        audio_mime: Optional[str] = None

        if include_audio:
            try:
                audio_result = await synthesize_speech(
                    llm_result.text,
                    settings=self.settings,
                    prefer_ogg=prefer_ogg,
                )
                audio_id = self._save_audio_temp(audio_result)
                audio_url = f"/api/audio/{audio_id}"
                audio_mime = audio_result.mime_type
            except Exception as exc:
                logger.warning("TTS synthesis skipped due to error: %s", exc)

        providers = {
            "stt": stt_provider_override or "text",
            "llm": llm_result.provider,
            "tts": audio_result.provider if audio_result else "disabled",
        }

        reply = AssistantReply(
            user_id=user_id,
            input_text=cleaned,
            detected_dialect=analysis.dialect,
            dialect_label=analysis.response_language_label,
            dialect_confidence=analysis.confidence,
            reply_text=llm_result.text,
            audio_url=audio_url,
            audio_mime_type=audio_mime,
            sources=sources,
            providers_used=providers,
        )
        return PipelineOutput(reply=reply, audio=audio_result)

    async def process_audio(
        self,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        user_id: str,
        account_id: Optional[str] = None,
        temporary: bool = False,
        preferred_dialect: Optional[DialectCode] = None,
        include_audio: bool = True,
        prefer_ogg: bool = False,
    ) -> PipelineOutput:
        """Transcribe voice audio and run the full BOLI response pipeline."""
        transcription = await transcribe_audio(
            audio_bytes=audio_bytes,
            filename=filename,
            mime_type=mime_type,
            settings=self.settings,
        )
        if not transcription.text:
            transcription_text = "मुझे आवाज साफ नहीं सुनाई दी, कृपया दोबारा बोलिए।"
        else:
            transcription_text = transcription.text

        return await self.process_text(
            text=transcription_text,
            user_id=user_id,
            account_id=account_id,
            temporary=temporary,
            preferred_dialect=preferred_dialect,
            include_audio=include_audio,
            prefer_ogg=prefer_ogg,
            stt_provider_override=transcription.provider,
        )

    def get_audio_file(self, audio_id: str) -> Optional[Path]:
        """Safely resolve a cached audio file by ID."""
        safe_name = Path(audio_id).name
        if safe_name != audio_id or ".." in safe_name:
            return None
        path = self.audio_dir / safe_name
        return path if path.is_file() else None

    def _save_audio_temp(self, synthesis: SynthesisResult) -> str:
        self._prune_old_audio()
        filename = f"{uuid.uuid4().hex}.{synthesis.extension}"
        target = self.audio_dir / filename
        target.write_bytes(synthesis.audio_bytes)
        return filename

    def _prune_old_audio(self, max_age_seconds: int = 1800, max_files: int = 80) -> None:
        now = time.time()
        files = sorted(self.audio_dir.iterdir(), key=lambda p: p.stat().st_mtime)
        for path in files:
            if not path.is_file():
                continue
            if now - path.stat().st_mtime > max_age_seconds:
                path.unlink(missing_ok=True)
        remaining = [p for p in sorted(self.audio_dir.iterdir(), key=lambda p: p.stat().st_mtime) if p.is_file()]
        while len(remaining) > max_files:
            oldest = remaining.pop(0)
            oldest.unlink(missing_ok=True)
