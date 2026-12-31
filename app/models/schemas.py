"""Pydantic schemas for BOLI API and WhatsApp integration."""

from typing import Literal, Optional

from pydantic import BaseModel, Field

DialectCode = Literal["garhwali", "kumaoni", "hindi", "hinglish", "english"]


class DialectAnalysis(BaseModel):
    """Result of analyzing user text for Uttarakhand dialect & script."""

    dialect: DialectCode
    confidence: float = Field(ge=0.0, le=1.0)
    matched_markers: list[str] = Field(default_factory=list)
    normalized_query: str
    response_language_label: str


class KnowledgeDocument(BaseModel):
    """A single curated entry in the Uttarakhand knowledge base."""

    id: str
    category: Literal[
        "government_schemes",
        "agriculture",
        "tourism",
        "culture",
        "helplines",
        "everyday",
    ]
    title_hi: str
    title_en: str
    summary_hi: str
    details_hi: str
    keywords: list[str] = Field(default_factory=list)
    region: str = "Uttarakhand"
    source: str = ""


class RetrievalHit(BaseModel):
    """A ranked knowledge base match."""

    document: KnowledgeDocument
    score: float


class TextChatRequest(BaseModel):
    """Request body for text-based assistant interaction."""

    message: str = Field(..., min_length=1, max_length=2000)
    user_id: str = Field(default="web-user", max_length=128)
    account_id: Optional[str] = Field(default=None, max_length=128)
    temporary: bool = False
    preferred_dialect: Optional[DialectCode] = None
    include_audio: bool = True


class LoginRequest(BaseModel):
    """Lightweight sign-in request to persist & restore user chat history."""

    identifier: str = Field(..., min_length=2, max_length=80)
    display_name: Optional[str] = Field(default=None, max_length=60)


class AssistantReply(BaseModel):
    """Unified response returned by the BOLI assistant pipeline."""

    user_id: str
    input_text: str
    detected_dialect: DialectCode
    dialect_label: str
    dialect_confidence: float
    reply_text: str
    audio_url: Optional[str] = None
    audio_mime_type: Optional[str] = None
    sources: list[dict[str, str]] = Field(default_factory=list)
    providers_used: dict[str, str] = Field(default_factory=dict)


class HealthStatus(BaseModel):
    """Health and active free-tier provider diagnostics."""

    status: str
    app_name: str
    environment: str
    knowledge_base_docs: int
    providers: dict[str, str]
    whatsapp_configured: bool
