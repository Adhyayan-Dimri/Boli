"""Configuration management for BOLI."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "BOLI"
    app_env: str = "development"
    host: str = "0.0.0.0"
    port: int = 8000
    base_url: str = "http://localhost:8000"

    # Provider selection
    stt_provider: Literal["auto", "groq", "huggingface", "faster_whisper", "mock"] = "auto"
    llm_provider: Literal["auto", "groq", "gemini", "openrouter", "ollama", "fallback"] = "auto"
    tts_provider: Literal["auto", "edge_tts", "gtts", "mock"] = "auto"

    # Free Cloud APIs
    groq_api_key: str = ""
    groq_stt_model: str = "whisper-large-v3-turbo"
    groq_llm_model: str = "openai/gpt-oss-120b"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    openrouter_api_key: str = ""
    openrouter_model: str = "meta-llama/llama-3.3-70b-instruct:free"

    hf_api_token: str = ""
    hf_stt_model: str = "openai/whisper-large-v3-turbo"

    # Local Models
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.2"
    whisper_local_model: str = "small"

    # TTS Settings
    edge_tts_voice: str = "hi-IN-SwaraNeural"
    edge_tts_rate: str = "-5%"

    # WhatsApp Cloud API
    whatsapp_verify_token: str = "boli-uttarakhand-verify"
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_graph_version: str = "v21.0"
    whatsapp_send_audio_reply: bool = True

    # Storage & RAG
    database_path: str = "./data/boli.db"
    knowledge_base_path: str = "./data/knowledge_base.json"
    max_history_turns: int = 8

    @property
    def knowledge_base_file(self) -> Path:
        return Path(self.knowledge_base_path)

    @property
    def database_file(self) -> Path:
        return Path(self.database_path)


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
