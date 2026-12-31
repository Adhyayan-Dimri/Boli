"""Tests for Uttarakhand dialect detection and query expansion."""

from app.services.dialect import build_dialect_instruction, detect_dialect
from app.services.llm import _build_turn_directive


def test_detects_garhwali_devanagari():
    res = detect_dialect("पैलाग भुला, नंदा गौरा योजना कख और कनी मिलदी छ?")
    assert res.dialect == "garhwali"
    assert res.confidence >= 0.65
    assert "नंदा गौरा" in res.normalized_query


def test_detects_kumaoni_devanagari():
    res = detect_dialect("पैलाग दाज्यू, भलो छ? घस्यारी योजना में कतु मदद मिलै छु?")
    assert res.dialect == "kumaoni"
    assert res.confidence >= 0.65


def test_detects_hindi_devanagari():
    res = detect_dialect("उत्तराखंड में चार धाम यात्रा का पंजीकरण कैसे होता है?")
    assert res.dialect == "hindi"


def test_detects_hinglish():
    res = detect_dialect("char dham yatra ka registration kaise karein")
    assert res.dialect == "hinglish"


def test_detects_english():
    res = detect_dialect("Tell me about Uttarakhand homestay subsidy scheme")
    assert res.dialect == "english"


def test_garhwali_prompt_forbids_hindi_endings_and_switches_mid_chat():
    instr = build_dialect_instruction("garhwali")
    assert "मिलदी छ" in instr
    assert "नौनी" in instr

    directive = _build_turn_directive("garhwali", dialect_switched=True)
    assert "पिछली भाषा बदलो" in directive
    assert "गढ़वाली" in directive
