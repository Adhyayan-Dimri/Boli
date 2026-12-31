"""FastAPI application for BOLI – Uttarakhand AI Voice Assistant & WhatsApp Cloud Webhook."""

import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from fastapi import BackgroundTasks, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from app.config import Settings, get_settings
from app.models.schemas import AssistantReply, DialectCode, HealthStatus, LoginRequest, TextChatRequest
from app.services.assistant import BoliAssistant
from app.services.whatsapp import (
    IncomingWhatsAppMessage,
    WhatsAppClient,
    extract_incoming_messages,
    verify_webhook_signature,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).parent / "static"


def create_app(settings_override: Optional[Settings] = None) -> FastAPI:
    """Create and configure the BOLI FastAPI application."""
    settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        assistant = BoliAssistant(settings=settings)
        wa_client = WhatsAppClient(settings=settings)
        app.state.settings = settings
        app.state.assistant = assistant
        app.state.whatsapp = wa_client
        logger.info(
            "BOLI started | KB docs=%d | Providers=%s | WhatsApp configured=%s",
            len(assistant.kb.documents),
            assistant.active_providers(),
            wa_client.is_configured,
        )
        yield

    app = FastAPI(
        title="BOLI – Uttarakhand AI Voice Assistant",
        description=(
            "Multilingual AI WhatsApp voice assistant for Garhwali, Kumaoni, and Hindi "
            "built with FastAPI, free open-weight AI models, and Meta WhatsApp Cloud API."
        ),
        version="0.1.0",
        lifespan=lifespan,
    )

    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/", include_in_schema=False)
    async def serve_playground() -> FileResponse:
        index_path = STATIC_DIR / "index.html"
        if not index_path.exists():
            raise HTTPException(status_code=404, detail="Web UI not found")
        return FileResponse(index_path)

    @app.get("/health", response_model=HealthStatus)
    async def health(request: Request) -> HealthStatus:
        assistant: BoliAssistant = request.app.state.assistant
        wa_client: WhatsAppClient = request.app.state.whatsapp
        cfg: Settings = request.app.state.settings
        return HealthStatus(
            status="ok",
            app_name=cfg.app_name,
            environment=cfg.app_env,
            knowledge_base_docs=len(assistant.kb.documents),
            providers=assistant.active_providers(),
            whatsapp_configured=wa_client.is_configured,
        )

    @app.get("/api/topics")
    async def list_topics(request: Request) -> dict[str, Any]:
        """Expose curated Uttarakhand knowledge categories & sample prompts for the UI."""
        assistant: BoliAssistant = request.app.state.assistant
        items = [
            {
                "id": doc.id,
                "category": doc.category,
                "title_hi": doc.title_hi,
                "title_en": doc.title_en,
                "summary_hi": doc.summary_hi,
            }
            for doc in assistant.kb.documents
        ]
        return {"count": len(items), "topics": items}

    @app.post("/api/chat", response_model=AssistantReply)
    async def chat_text(body: TextChatRequest, request: Request) -> AssistantReply:
        """Process a text message (Garhwali, Kumaoni, Hindi, Hinglish, or English)."""
        assistant: BoliAssistant = request.app.state.assistant
        output = await assistant.process_text(
            text=body.message,
            user_id=body.user_id,
            account_id=body.account_id,
            temporary=body.temporary,
            preferred_dialect=body.preferred_dialect,
            include_audio=body.include_audio,
            prefer_ogg=False,
        )
        return output.reply

    @app.post("/api/voice", response_model=AssistantReply)
    async def chat_voice(
        request: Request,
        audio: UploadFile = File(...),
        user_id: str = Form("web-user"),
        account_id: Optional[str] = Form(None),
        temporary: bool = Form(False),
        preferred_dialect: Optional[DialectCode] = Form(None),
        include_audio: bool = Form(True),
    ) -> AssistantReply:
        """Process an uploaded or recorded voice message and return text + spoken audio."""
        assistant: BoliAssistant = request.app.state.assistant
        audio_bytes = await audio.read()
        if not audio_bytes:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")
        if len(audio_bytes) > 16 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Audio file exceeds 16 MB limit.")

        output = await assistant.process_audio(
            audio_bytes=audio_bytes,
            filename=audio.filename or "voice.webm",
            mime_type=audio.content_type or "audio/webm",
            user_id=user_id,
            account_id=account_id,
            temporary=temporary,
            preferred_dialect=preferred_dialect,
            include_audio=include_audio,
            prefer_ogg=False,
        )
        return output.reply

    @app.post("/api/auth/login")
    async def login_account(body: LoginRequest, request: Request) -> dict[str, Any]:
        """Lightweight account sign-in to load and persist previous conversations."""
        assistant: BoliAssistant = request.app.state.assistant
        account = assistant.memory.login_or_create_account(
            identifier=body.identifier,
            display_name=body.display_name,
        )
        sessions = assistant.memory.list_sessions(account["account_id"])
        return {**account, "sessions": sessions}

    @app.get("/api/sessions")
    async def list_account_sessions(
        request: Request,
        account_id: str = Query(..., min_length=1),
    ) -> dict[str, Any]:
        assistant: BoliAssistant = request.app.state.assistant
        return {"sessions": assistant.memory.list_sessions(account_id)}

    @app.get("/api/sessions/{session_id}/messages")
    async def get_session_messages(
        session_id: str,
        request: Request,
        account_id: str = Query(..., min_length=1),
    ) -> dict[str, Any]:
        assistant: BoliAssistant = request.app.state.assistant
        data = assistant.memory.get_session_messages(session_id, account_id)
        if not data:
            raise HTTPException(status_code=404, detail="Session not found.")
        return data

    @app.delete("/api/sessions/{session_id}")
    async def delete_account_session(
        session_id: str,
        request: Request,
        account_id: str = Query(..., min_length=1),
    ) -> dict[str, str]:
        assistant: BoliAssistant = request.app.state.assistant
        deleted = assistant.memory.delete_session(session_id, account_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Session not found.")
        return {"status": "deleted", "session_id": session_id}

    @app.get("/api/audio/{audio_id}")
    async def get_generated_audio(audio_id: str, request: Request) -> FileResponse:
        """Serve generated TTS audio files for the web playground."""
        assistant: BoliAssistant = request.app.state.assistant
        path = assistant.get_audio_file(audio_id)
        if not path:
            raise HTTPException(status_code=404, detail="Audio file not found or expired.")
        media_type = "audio/ogg" if path.suffix == ".ogg" else "audio/mpeg"
        return FileResponse(path, media_type=media_type, filename=path.name)

    @app.post("/api/reset/{user_id}")
    async def reset_user_session(user_id: str, request: Request) -> dict[str, str]:
        assistant: BoliAssistant = request.app.state.assistant
        assistant.memory.clear_history(user_id)
        assistant.memory.set_preferred_dialect(user_id, None)
        return {"status": "cleared", "user_id": user_id}

    # --- Meta WhatsApp Cloud API Webhook ---

    @app.get("/webhook")
    async def whatsapp_verify(
        request: Request,
        hub_mode: Optional[str] = Query(None, alias="hub.mode"),
        hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token"),
        hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
    ) -> Response:
        """Handle Meta WhatsApp Cloud API webhook verification challenge."""
        cfg: Settings = request.app.state.settings
        if (
            hub_mode == "subscribe"
            and hub_verify_token
            and hmac.compare_digest(hub_verify_token, cfg.whatsapp_verify_token)
            and hub_challenge is not None
        ):
            return PlainTextResponse(content=hub_challenge, status_code=200)
        raise HTTPException(status_code=403, detail="Webhook verification failed.")

    @app.post("/webhook")
    async def whatsapp_incoming(
        request: Request,
        background_tasks: BackgroundTasks,
        x_hub_signature_256: Optional[str] = Header(None, alias="X-Hub-Signature-256"),
    ) -> JSONResponse:
        """Receive WhatsApp Cloud API events and process messages asynchronously."""
        cfg: Settings = request.app.state.settings
        raw_body = await request.body()

        if not verify_webhook_signature(raw_body, x_hub_signature_256, cfg.whatsapp_app_secret):
            raise HTTPException(status_code=403, detail="Invalid X-Hub-Signature-256.")

        try:
            payload = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid JSON payload.")

        messages = extract_incoming_messages(payload)
        for msg in messages:
            background_tasks.add_task(
                _handle_whatsapp_message,
                msg,
                request.app.state.assistant,
                request.app.state.whatsapp,
                cfg,
            )

        # Always acknowledge webhook receipt quickly so Meta does not retry.
        return JSONResponse({"status": "accepted", "queued": len(messages)}, status_code=200)

    return app


async def _handle_whatsapp_message(
    msg: IncomingWhatsAppMessage,
    assistant: BoliAssistant,
    wa_client: WhatsAppClient,
    settings: Settings,
) -> None:
    """Process one WhatsApp text or voice note and reply in text + audio."""
    try:
        await wa_client.mark_as_read(msg.message_id)
        send_audio = settings.whatsapp_send_audio_reply

        if msg.msg_type == "audio" and msg.audio_id:
            audio_bytes, mime_type = await wa_client.download_media(msg.audio_id)
            ext = "ogg" if "ogg" in mime_type else "mp3"
            output = await assistant.process_audio(
                audio_bytes=audio_bytes,
                filename=f"wa_voice.{ext}",
                mime_type=mime_type,
                user_id=msg.from_number,
                include_audio=send_audio,
                prefer_ogg=True,
            )
        elif msg.text:
            output = await assistant.process_text(
                text=msg.text,
                user_id=msg.from_number,
                include_audio=send_audio,
                prefer_ogg=True,
            )
        elif msg.msg_type == "unsupported":
            await wa_client.send_text_message(
                msg.from_number,
                "पैलाग! अभी मैं केवल लिखकर भेजे गए संदेश या आवाज़ (वॉयस नोट) समझ सकती हूँ। कृपया बोलकर या लिखकर अपना सवाल पूछें।",
            )
            return
        else:
            return

        await wa_client.send_text_message(msg.from_number, output.reply.reply_text)

        if send_audio and output.audio:
            media_id = await wa_client.upload_media(
                audio_bytes=output.audio.audio_bytes,
                mime_type=output.audio.mime_type,
                filename=f"boli_reply.{output.audio.extension}",
            )
            await wa_client.send_audio_message(msg.from_number, media_id)

    except Exception as exc:
        logger.exception("Error processing WhatsApp message %s: %s", msg.message_id, exc)
        try:
            await wa_client.send_text_message(
                msg.from_number,
                "क्षमा करें, अभी तकनीकी समस्या आ गई है। कृपया थोड़ी देर बाद फिर से संदेश भेजें।",
            )
        except Exception:
            pass


app = create_app()
