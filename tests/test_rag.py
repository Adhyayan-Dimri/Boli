"""Tests for the Uttarakhand BM25 RAG knowledge base."""

from pathlib import Path

from app.services.dialect import detect_dialect
from app.services.rag import KnowledgeBase


KB_PATH = Path(__file__).resolve().parent.parent / "data" / "knowledge_base.json"


def test_knowledge_base_loads_documents():
    kb = KnowledgeBase(KB_PATH)
    assert len(kb.documents) >= 15


def test_retrieves_nanda_gaura_for_garhwali_query():
    kb = KnowledgeBase(KB_PATH)
    analysis = detect_dialect("मेरी नौनी का वास्ता नंदा गौरा योजना कनी छ?")
    hits = kb.search(analysis.normalized_query, top_k=3)
    assert hits
    assert hits[0].document.id == "scheme-nanda-gaura"


def test_retrieves_ghasyari_and_millets():
    kb = KnowledgeBase(KB_PATH)
    ghasyari_hits = kb.search("पहाड़ में पशु चारा और घस्यारी योजना", top_k=2)
    assert ghasyari_hits[0].document.id == "scheme-ghasyari"

    millet_hits = kb.search("मडुआ और झंगोरा की खेती", top_k=2)
    assert millet_hits[0].document.id == "agri-millets-pahadi"


def test_retrieves_helplines():
    kb = KnowledgeBase(KB_PATH)
    hits = kb.search("emergency ambulance 108 disaster helpline", top_k=2)
    assert hits
    assert hits[0].document.id == "helplines-uttarakhand"
