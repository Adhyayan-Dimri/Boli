<div align="center">
  <img src="app/static/boli-logo.png" alt="BOLI Logo" width="112" />
  <h1>BOLI (बोली)</h1>
  <p><strong>AI-Powered Voice &amp; Chat Assistant for Uttarakhand — Garhwali, Kumaoni &amp; Hindi</strong></p>
  <p>
    <em>Empowering citizens, farmers, travelers, and elderly residents across Devbhoomi with accessible regional-dialect voice AI.</em>
  </p>
</div>

---

## Overview

**BOLI (बोली)** is an open-source, 100% free-tier–compatible multilingual AI assistant built specifically for **Uttarakhand**. Users can speak or type naturally in **Garhwali (गढ़वाली)**, **Kumaoni (कुमाऊँनी)**, **Hindi (हिन्दी)**, **Hinglish**, or **English** and receive grounded, conversational responses in both **text and spoken audio**.

### Key Highlights

- **Authentic Regional Dialect Engine**: Dedicated Garhwali & Kumaoni lexical detection, query expansion, strict grammar rules, and mid-conversation dialect switching (even when typing in Hindi or English while Garhwali/Kumaoni is selected).
- **Curated Uttarakhand Knowledge Base (BM25 RAG)**: Zero-dependency retriever covering state government schemes (*नंदा गौरा*, *महालक्ष्मी किट*, *घस्यारी कल्याण*, *मुख्यमंत्री स्वरोजगार*, *वीर चंद्र सिंह गढ़वाली पर्यटन योजना*, *होमस्टे*, *अटल आयुष्मान*, *वात्सल्य*), pahadi agriculture (*मडुआ*, *झंगोरा*, *गहत*, *भट्ट*, horticulture/polyhouse, *नौला/चाल-खाल*), Char Dham & tourism, folk festivals (*हरेला*, *फूलदेई*, *इगास बग्वाल*, *घुघुतिया*, *ऐपण*), and emergency helplines (`112`, `108`, `1905`, `1070`, `1800-180-1551`).
- **Modern Liquid-Glass Web Workspace**:
  - Collapsible sidebar (closed by default) with **Devbhoomi Atlas** interactive discovery cards.
  - **Account Sign-In** for persistent saved chats + **Temporary Chat** mode (kept strictly in RAM, never saved to SQLite).
  - Live browser microphone recording, audio file upload, and spoken neural audio replies.
- **Resilient Free AI Pipeline**:
  - **STT**: Groq (`whisper-large-v3-turbo`), Hugging Face Inference, or local `faster-whisper`.
  - **LLM**: Auto-failover chain (**Groq `openai/gpt-oss-120b` → `qwen/qwen3.8-27b` → `openai/gpt-oss-20b` → OpenRouter `:free` → Gemini → Ollama → built-in Uttarakhand RAG Fallback**).
  - **TTS**: `edge-tts` (`hi-IN-SwaraNeural`) with `gTTS` fallback and optional `ffmpeg` OGG/Opus conversion.
- **WhatsApp Cloud API Ready (Future-Ready)**: Webhook verification (`GET /webhook`), `X-Hub-Signature-256` validation, and bidirectional text/voice note handlers (`POST /webhook`) are included in the backend for Meta WhatsApp Cloud API activation.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend** | Python 3.11, FastAPI, Uvicorn, Pydantic v2, HTTPX |
| **Frontend** | Semantic HTML5, Modern CSS (`light-dark()`, `view()` scroll animations, Liquid 3D Glassmorphism), Vanilla JS |
| **Retrieval & Memory** | Pure-Python BM25 Retriever + SQLite (`accounts`, `chat_sessions`, `messages`) |
| **Speech & LLM** | Groq Whisper & Open-Weight LLMs, OpenRouter, Gemini, Ollama, `edge-tts`, `gTTS` |
| **Deployment** | Docker, Docker Compose (with optional local Ollama profile), Render (`render.yaml`), `./start.sh` |

---

## Quick Start

### 1. One-Command Launcher (`./start.sh`)
```bash
git clone <your-repo-url>
cd Boli
cp .env.example .env   # Optional: add GROQ_API_KEY for full Whisper STT + LLM
./start.sh
```
`start.sh` automatically:
- Creates `.env` from `.env.example` if missing
- Detects free ports starting at `8000`
- Starts via **Docker Compose** if Docker is running, or falls back to `.venv` + **Uvicorn**
- Opens your browser automatically once `/health` responds `200 OK`

### 2. Docker Compose
```bash
cp .env.example .env
docker compose up --build
```
To run with **unlimited local AI via Ollama** (no external API quotas):
```bash
docker compose --profile local-ai up --build
docker exec -it boli-ollama ollama pull llama3.2
# Set OLLAMA_BASE_URL=http://ollama:11434 in .env
```

### 3. Manual Python Setup (`uv`)
```bash
uv venv --python 3.11
uv pip install -e ".[dev]"
cp .env.example .env
.venv/bin/uvicorn app.main:app --reload --port 8000
```

---

## Environment Configuration

Copy `.env.example` to `.env` (never commit `.env`):

| Variable | Description | Default |
| :--- | :--- | :--- |
| `GROQ_API_KEY` | Free API key from [console.groq.com](https://console.groq.com) for Whisper STT & LLM | `""` |
| `GROQ_LLM_MODEL` | Primary Groq LLM model (auto-rotates on rate limit) | `openai/gpt-oss-120b` |
| `GROQ_STT_MODEL` | Groq Whisper speech-to-text model | `whisper-large-v3-turbo` |
| `OPENROUTER_API_KEY` | Optional backup free LLM provider | `""` |
| `GEMINI_API_KEY` | Optional backup Gemini free-tier key | `""` |
| `EDGE_TTS_VOICE` | Neural voice for spoken replies | `hi-IN-SwaraNeural` |
| `WHATSAPP_*` | Optional Meta WhatsApp Cloud API credentials (for future WhatsApp activation) | `""` |

> BOLI also runs out-of-the-box with **zero API keys** using the local BM25 Uttarakhand RAG responder + `edge-tts`.

---

## Project Structure

```text
Boli/
├── app/
│   ├── main.py                 # FastAPI entrypoint, API routes & WhatsApp webhook
│   ├── config.py               # Pydantic settings
│   ├── models/schemas.py       # Request/response schemas
│   ├── services/
│   │   ├── assistant.py        # End-to-end STT -> Dialect -> RAG -> LLM -> TTS orchestrator
│   │   ├── dialect.py          # Garhwali, Kumaoni, Hindi, Hinglish & English engine
│   │   ├── llm.py              # Multi-provider LLM router, Garhwali guard & RAG fallback
│   │   ├── memory.py           # SQLite accounts, saved sessions & conversation memory
│   │   ├── rag.py              # BM25 Uttarakhand knowledge base retriever
│   │   ├── stt.py              # Speech-to-Text providers (Groq, HF, faster-whisper)
│   │   ├── tts.py              # Free Text-to-Speech (edge-tts, gTTS, ffmpeg OGG)
│   │   └── whatsapp.py         # Meta WhatsApp Cloud API client & signature verification
│   └── static/                 # Web UI (index.html, styles.css, app.js, boli-logo.png)
├── data/knowledge_base.json    # Curated Uttarakhand schemes, farming, travel & culture KB
├── tests/                      # Automated pytest suite
├── Dockerfile
├── docker-compose.yml
├── render.yaml
├── start.sh
└── .env.example
```

---

## API Endpoints

- `GET /` — Web voice & chat interface
- `GET /health` — Server diagnostics & active providers
- `GET /api/topics` — Curated Uttarakhand knowledge base topics
- `POST /api/chat` — Text chat (`message`, `user_id`, `account_id`, `temporary`, `preferred_dialect`, `include_audio`)
- `POST /api/voice` — Audio upload/recording transcription + reply
- `GET /api/audio/{audio_id}` — Stream synthesized TTS audio
- `POST /api/auth/login` — Lightweight sign-in to access saved chat sessions
- `GET /api/sessions` & `GET /api/sessions/{session_id}/messages` & `DELETE /api/sessions/{session_id}` — Saved session management
- `GET /webhook` & `POST /webhook` — Meta WhatsApp Cloud API webhook

---

## Running Tests

```bash
.venv/bin/pytest -v
```

---

## Deploying to Render (Free Tier)

1. Push this repository to GitHub (`.gitignore` excludes `.env`, `.venv/`, `data/*.db`, `tmp_audio/`, and `boli.egg-info/`).
2. In [Render](https://render.com), select **New + → Blueprint** and connect your GitHub repository (`render.yaml` + `Dockerfile` are preconfigured).
3. Add your `GROQ_API_KEY` (and any optional backup keys) in Render's Environment tab.
