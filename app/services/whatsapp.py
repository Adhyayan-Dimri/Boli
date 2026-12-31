"""Meta WhatsApp Cloud API webhook parsing, signature verification, and messaging client."""

import hashlib
import hmac
import logging
from dataclasses import dataclass
from typing import Any, Optional

import httpx

from app.config import Settings

logger = logging.getLogger(__name__)


@dataclass
class IncomingWhatsAppMessage:
    """Normalized incoming WhatsApp message event."""

    message_id: str
    from_number: str
    sender_name: str
    msg_type: str
    text: Optional[str] = None
    audio_id: Optional[str] = None
    audio_mime_type: Optional[str] = None


def verify_webhook_signature(
    payload_bytes: bytes,
    signature_header: Optional[str],
    app_secret: str,
) -> bool:
    """Verify Meta's `X-Hub-Signature-256` header when WHATSAPP_APP_SECRET is configured."""
    if not app_secret:
        return True
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(
        app_secret.encode("utf-8"),
        payload_bytes,
        hashlib.sha256,
    ).hexdigest()
    provided = signature_header.split("=", 1)[1].strip()
    return hmac.compare_digest(expected, provided)


def extract_incoming_messages(payload: dict[str, Any]) -> list[IncomingWhatsAppMessage]:
    """Extract user messages from a Meta WhatsApp Cloud API webhook payload."""
    results: list[IncomingWhatsAppMessage] = []

    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            contacts = {
                c.get("wa_id"): c.get("profile", {}).get("name", "")
                for c in value.get("contacts", [])
                if c.get("wa_id")
            }

            for msg in value.get("messages", []):
                msg_id = msg.get("id", "")
                from_number = msg.get("from", "")
                msg_type = msg.get("type", "")
                sender_name = contacts.get(from_number, "")

                if not msg_id or not from_number:
                    continue

                if msg_type == "text":
                    body = (msg.get("text") or {}).get("body", "").strip()
                    if body:
                        results.append(
                            IncomingWhatsAppMessage(
                                message_id=msg_id,
                                from_number=from_number,
                                sender_name=sender_name,
                                msg_type="text",
                                text=body,
                            )
                        )
                elif msg_type == "audio":
                    audio = msg.get("audio") or {}
                    audio_id = audio.get("id")
                    if audio_id:
                        results.append(
                            IncomingWhatsAppMessage(
                                message_id=msg_id,
                                from_number=from_number,
                                sender_name=sender_name,
                                msg_type="audio",
                                audio_id=audio_id,
                                audio_mime_type=audio.get("mime_type", "audio/ogg"),
                            )
                        )
                elif msg_type == "interactive":
                    interactive = msg.get("interactive") or {}
                    reply_obj = (
                        interactive.get("button_reply")
                        or interactive.get("list_reply")
                        or {}
                    )
                    title = (reply_obj.get("title") or "").strip()
                    if title:
                        results.append(
                            IncomingWhatsAppMessage(
                                message_id=msg_id,
                                from_number=from_number,
                                sender_name=sender_name,
                                msg_type="text",
                                text=title,
                            )
                        )
                elif msg_type == "button":
                    btn_text = (msg.get("button") or {}).get("text", "").strip()
                    if btn_text:
                        results.append(
                            IncomingWhatsAppMessage(
                                message_id=msg_id,
                                from_number=from_number,
                                sender_name=sender_name,
                                msg_type="text",
                                text=btn_text,
                            )
                        )
                elif msg_type in {"image", "video", "document", "sticker", "location", "contacts"}:
                    results.append(
                        IncomingWhatsAppMessage(
                            message_id=msg_id,
                            from_number=from_number,
                            sender_name=sender_name,
                            msg_type="unsupported",
                        )
                    )

    return results


class WhatsAppClient:
    """Async client for Meta WhatsApp Cloud API."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.base_url = f"https://graph.facebook.com/{settings.whatsapp_graph_version}"

    @property
    def is_configured(self) -> bool:
        return bool(
            self.settings.whatsapp_access_token
            and self.settings.whatsapp_phone_number_id
        )

    def _auth_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.settings.whatsapp_access_token}"}

    async def mark_as_read(self, message_id: str) -> None:
        if not self.is_configured:
            return
        url = f"{self.base_url}/{self.settings.whatsapp_phone_number_id}/messages"
        payload = {
            "messaging_product": "whatsapp",
            "status": "read",
            "message_id": message_id,
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, headers=self._auth_headers(), json=payload)
            if resp.is_error:
                logger.warning("Failed to mark message read: %s", resp.text)

    async def download_media(self, media_id: str) -> tuple[bytes, str]:
        """Fetch WhatsApp media metadata and download raw bytes."""
        if not self.is_configured:
            raise RuntimeError("WhatsApp credentials are not configured.")

        async with httpx.AsyncClient(timeout=30.0) as client:
            meta_resp = await client.get(
                f"{self.base_url}/{media_id}",
                headers=self._auth_headers(),
            )
            meta_resp.raise_for_status()
            meta = meta_resp.json()
            media_url = meta["url"]
            mime_type = meta.get("mime_type", "audio/ogg")

            bin_resp = await client.get(media_url, headers=self._auth_headers())
            bin_resp.raise_for_status()
            return bin_resp.content, mime_type

    async def upload_media(
        self,
        audio_bytes: bytes,
        mime_type: str,
        filename: str,
    ) -> str:
        """Upload generated audio to WhatsApp Cloud API and return media ID."""
        if not self.is_configured:
            raise RuntimeError("WhatsApp credentials are not configured.")

        url = f"{self.base_url}/{self.settings.whatsapp_phone_number_id}/media"
        # WhatsApp media upload expects base mime type without codec suffix in multipart metadata
        clean_mime = mime_type.split(";")[0].strip()
        files = {"file": (filename, audio_bytes, clean_mime)}
        data = {"messaging_product": "whatsapp", "type": clean_mime}

        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                url,
                headers=self._auth_headers(),
                files=files,
                data=data,
            )
            resp.raise_for_status()
            return resp.json()["id"]

    async def send_text_message(self, to: str, text: str) -> None:
        if not self.is_configured:
            return
        url = f"{self.base_url}/{self.settings.whatsapp_phone_number_id}/messages"
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "text",
            "text": {"preview_url": False, "body": text[:4096]},
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, headers=self._auth_headers(), json=payload)
            resp.raise_for_status()

    async def send_audio_message(self, to: str, media_id: str) -> None:
        if not self.is_configured:
            return
        url = f"{self.base_url}/{self.settings.whatsapp_phone_number_id}/messages"
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "audio",
            "audio": {"id": media_id},
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, headers=self._auth_headers(), json=payload)
            resp.raise_for_status()
