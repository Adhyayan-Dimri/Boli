"""End-to-end FastAPI endpoint tests using deterministic mock STT/TTS and RAG fallback."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _make_test_client(tmp_path: Path) -> TestClient:
    kb_path = Path(__file__).resolve().parent.parent / "data" / "knowledge_base.json"
    settings = Settings(
        app_env="test",
        stt_provider="mock",
        llm_provider="fallback",
        tts_provider="mock",
        groq_api_key="",
        gemini_api_key="",
        openrouter_api_key="",
        hf_api_token="",
        whatsapp_verify_token="test-verify-token",
        whatsapp_app_secret="",
        database_path=str(tmp_path / "test_boli.db"),
        knowledge_base_path=str(kb_path),
    )
    app = create_app(settings_override=settings)
    return TestClient(app)


def test_health_and_ui_routes(tmp_path: Path):
    with _make_test_client(tmp_path) as client:
        ui = client.get("/")
        assert ui.status_code == 200
        assert "BOLI" in ui.text
        assert "starter-grid" in ui.text
        assert "new-chat-btn" in ui.text
        assert "atlas-dialog" in ui.text
        assert "login-dialog" in ui.text
        assert "temp-chat-toggle" in ui.text
        assert "sidebar-collapsed" in ui.text
        assert "provider-status" not in ui.text

        css = client.get("/static/styles.css")
        assert css.status_code == 200
        assert "himalaya-silhouette" in css.text
        assert "animation-timeline: view()" in css.text

        js = client.get("/static/app.js")
        assert js.status_code == 200
        assert "boli_account_v1" in js.text

        logo = client.get("/static/boli-logo.png")
        assert logo.status_code == 200
        assert len(logo.content) > 100

        health = client.get("/health")
        assert health.status_code == 200
        data = health.json()
        assert data["status"] == "ok"
        assert data["knowledge_base_docs"] >= 15
        assert data["providers"] == {"stt": "mock", "llm": "fallback", "tts": "mock"}


def test_text_chat_and_audio_retrieval(tmp_path: Path):
    with _make_test_client(tmp_path) as client:
        resp = client.post(
            "/api/chat",
            json={
                "message": "पैलाग भुला, अटल आयुष्मान योजना कनी छ?",
                "user_id": "tester-1",
                "include_audio": True,
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["detected_dialect"] == "garhwali"
        assert "आयुष्मान" in body["reply_text"]
        assert body["audio_url"] is not None

        audio_resp = client.get(body["audio_url"])
        assert audio_resp.status_code == 200
        assert audio_resp.content == b"ID3MOCKAUDIO"


def test_voice_upload_pipeline(tmp_path: Path):
    with _make_test_client(tmp_path) as client:
        resp = client.post(
            "/api/voice",
            files={"audio": ("voice.ogg", b"OggS-dummy-bytes", "audio/ogg")},
            data={"user_id": "tester-voice", "include_audio": "true"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["providers_used"]["stt"] == "mock"
        assert body["providers_used"]["tts"] == "mock"
        assert body["reply_text"]


def test_whatsapp_webhook_verification_and_post(tmp_path: Path):
    with _make_test_client(tmp_path) as client:
        ok = client.get(
            "/webhook",
            params={
                "hub.mode": "subscribe",
                "hub.verify_token": "test-verify-token",
                "hub.challenge": "challenge-1234",
            },
        )
        assert ok.status_code == 200
        assert ok.text == "challenge-1234"

        bad = client.get(
            "/webhook",
            params={
                "hub.mode": "subscribe",
                "hub.verify_token": "wrong-token",
                "hub.challenge": "challenge-1234",
            },
        )
        assert bad.status_code == 403

        post = client.post("/webhook", json={"object": "whatsapp_business_account", "entry": []})
        assert post.status_code == 200
        assert post.json()["status"] == "accepted"


def test_account_sessions_and_temporary_chat_isolation(tmp_path: Path):
    with _make_test_client(tmp_path) as client:
        login = client.post(
            "/api/auth/login",
            json={"identifier": "adhyayan@uk", "display_name": "Adhyayan"},
        )
        assert login.status_code == 200
        acct = login.json()
        account_id = acct["account_id"]
        assert acct["sessions"] == []

        # Saved chat under logged-in account
        saved_resp = client.post(
            "/api/chat",
            json={
                "message": "नंदा गौरा योजना बताइए",
                "user_id": "sess-saved-1",
                "account_id": account_id,
                "temporary": False,
                "include_audio": False,
            },
        )
        assert saved_resp.status_code == 200

        # Temporary chat should NOT be saved even if account_id is supplied
        temp_resp = client.post(
            "/api/chat",
            json={
                "message": "मडुआ की खेती बताइए",
                "user_id": "sess-temp-1",
                "account_id": account_id,
                "temporary": True,
                "include_audio": False,
            },
        )
        assert temp_resp.status_code == 200

        sessions = client.get("/api/sessions", params={"account_id": account_id})
        assert sessions.status_code == 200
        listed = sessions.json()["sessions"]
        assert len(listed) == 1
        assert listed[0]["session_id"] == "sess-saved-1"

        msgs = client.get(
            "/api/sessions/sess-saved-1/messages",
            params={"account_id": account_id},
        )
        assert msgs.status_code == 200
        assert len(msgs.json()["messages"]) == 2

        deleted = client.delete(
            "/api/sessions/sess-saved-1",
            params={"account_id": account_id},
        )
        assert deleted.status_code == 200
        assert client.get("/api/sessions", params={"account_id": account_id}).json()["sessions"] == []
