"""Tests for Meta WhatsApp Cloud API webhook parsing and signature validation."""

import hashlib
import hmac

from app.services.whatsapp import extract_incoming_messages, verify_webhook_signature


def test_verify_webhook_signature_valid_and_invalid():
    secret = "test-app-secret"
    body = b'{"entry": []}'
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()

    assert verify_webhook_signature(body, sig, secret) is True
    assert verify_webhook_signature(body, "sha256=deadbeef", secret) is False
    assert verify_webhook_signature(body, None, secret) is False
    assert verify_webhook_signature(body, None, "") is True


def test_extract_text_and_audio_messages():
    payload = {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "contacts": [
                                {"wa_id": "919876543210", "profile": {"name": "Ramesh"}}
                            ],
                            "messages": [
                                {
                                    "from": "919876543210",
                                    "id": "wamid.1",
                                    "type": "text",
                                    "text": {"body": "पैलाग, मडुआ की खेती बताइए"},
                                },
                                {
                                    "from": "919876543210",
                                    "id": "wamid.2",
                                    "type": "audio",
                                    "audio": {"id": "media-123", "mime_type": "audio/ogg; codecs=opus"},
                                },
                            ],
                        }
                    }
                ]
            }
        ],
    }

    msgs = extract_incoming_messages(payload)
    assert len(msgs) == 2
    assert msgs[0].msg_type == "text"
    assert msgs[0].sender_name == "Ramesh"
    assert msgs[1].msg_type == "audio"
    assert msgs[1].audio_id == "media-123"


def test_extract_unsupported_media_types():
    payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {"from": "919876543210", "id": "wamid.3", "type": "image"}
                            ]
                        }
                    }
                ]
            }
        ]
    }
    msgs = extract_incoming_messages(payload)
    assert len(msgs) == 1
    assert msgs[0].msg_type == "unsupported"
