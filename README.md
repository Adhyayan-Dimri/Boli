<div align="center">
  <img src="app/static/boli-logo.png" alt="BOLI Logo" width="112" />
  <h1>BOLI (बोली)</h1>
  <p><strong>AI-Powered Voice &amp; Chat Assistant for Uttarakhand — Garhwali, Kumaoni &amp; Hindi</strong></p>
  <p>
    <em>Making information accessible across Devbhoomi through natural regional-dialect voice and text conversations.</em>
  </p>
</div>

---

## Why BOLI?

Millions of people across Uttarakhand—especially elders and residents in remote Garhwal and Kumaon villages—communicate most comfortably in **Garhwali**, **Kumaoni**, and **Hindi** rather than navigating complex portals or English forms.

**BOLI (बोली)** bridges that gap with an accessible, voice-first AI assistant grounded in verified Uttarakhand knowledge:
- Speak using your microphone, upload an audio clip, or type naturally.
- Receive clear, concise answers in **both readable text and spoken audio**.
- Switch dialects seamlessly at any point in a conversation—even if you type a question in English or Hindi while **Garhwali** or **Kumaoni** is active, BOLI replies in your chosen dialect.

---

## What You Can Ask BOLI

| Domain | Topics Covered | Example Prompts |
| :--- | :--- | :--- |
| **Government Schemes** | नंदा गौरा योजना, मुख्यमंत्री महालक्ष्मी किट, घस्यारी कल्याण, मुख्यमंत्री स्वरोजगार (MSY), वीर चंद्र सिंह गढ़वाली पर्यटन योजना, होमस्टे योजना, अटल आयुष्मान उत्तराखंड, वात्सल्य व पेंशन सहायता | *"पैलाग भुला, नंदा गौरा योजना कख और कनी मिलदी छ?"* |
| **Pahadi Agriculture & Water** | मडुआ (रागी), झंगोरा, गहत, काला भट्ट, चौलाई, MSP खरीद (MPACS), सेब-माल्टा-कीवी बागवानी, पॉलीहाउस सब्सिडी, नौला-धारा व चाल-खाल जल संरक्षण | *"पहाड़ों में मडुआ और झंगोरा की खेती व MSP बताओ"* |
| **Tourism & Char Dham** | चार धाम यात्रा पंजीकरण, बद्रीनाथ, केदारनाथ, गंगोत्री, यमुनोत्री, हेमकुंड साहिब, फूलों की घाटी, औली, चोपता, नैनीताल, मसूरी, जागेश्वर व कैंची धाम | *"चार धाम यात्रा पंजीकरण कैसे और कहाँ से होता है?"* |
| **Culture & Festivals** | हरेला, फूलदेई, इगास बग्वाल, घुघुतिया (उत्तरायणी), नंदा देवी राज जात, ऐपण कला (GI टैग), जागर, झोड़ा-चांचरी, मंडाण व पांडव नृत्य | *"पैलाग दाज्यू, हरेला और ऐपण की खास बात बताओ"* |
| **Emergency & Helplines** | पुलिस/आपातकाल (`112`), एम्बुलेंस (`108`), सीएम हेल्पलाइन (`1905`), आपदा नियंत्रण (`1070` / `1077`), महिला सहायता (`181`), किसान कॉल सेंटर (`1800-180-1551`), आयुष्मान (`14555`), यात्रा सहायता (`1364`) | *"उत्तराखंड के आपातकालीन और किसान हेल्पलाइन नंबर बताइए"* |

---

## Core Capabilities

- **Regional Dialect Engine**: Detects **Garhwali**, **Kumaoni**, **Hindi**, **Hinglish**, and **English**, expands regional vocabulary (e.g., *नौनी*, *पाणी*, *नौला*, *कोदा*) for accurate search, and enforces authentic Garhwali/Kumaoni grammar in responses.
- **Voice-In & Voice-Out**: Built-in browser microphone recording, audio file upload, speech recognition, and natural neural voice playback.
- **Devbhoomi Atlas**: Interactive topic explorer inside the sidebar to jump straight into Uttarakhand schemes, farming, travel, culture, and helplines.
- **Accounts & Temporary Chat**:
  - **Signed-in mode**: Saves your conversation threads in local SQLite so you can revisit and continue past chats anytime.
  - **Temporary Chat mode**: Keeps messages strictly in memory with zero history saved to disk.
- **Verified Local RAG Retrieval**: Uses an in-memory BM25 retriever over [data/knowledge_base.json](data/knowledge_base.json) so answers stay grounded in accurate scheme benefits, portals, and helpline numbers.

---

## Quick Start

### Option 1: One-Command Launcher (`./start.sh`)
```bash
git clone https://github.com/Adhyayan-Dimri/Boli.git
cd Boli
./start.sh
```
`start.sh` automatically finds an open port, starts via **Docker Compose** if Docker is running (or sets up `.venv` + **Uvicorn** locally), and opens your browser once the server is ready.

### Option 2: Docker Compose
```bash
docker compose up --build
```
To run with an **unlimited local LLM via Ollama** inside Docker:
```bash
docker compose --profile local-ai up --build
docker exec -it boli-ollama ollama pull llama3.2
```

### Option 3: Local Python (`uv`)
```bash
uv venv --python 3.11
uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

---

## Deploy 24/7 for Free on Cloudflare Workers + D1 (Recommended)

Run BOLI globally on Cloudflare's edge (**$0/month, no credit card required, never sleeps, 100k requests/day free**):

```bash
# 1. Install Node dependencies & log into Cloudflare
npm install
npx wrangler login

# 2. Create your free D1 serverless SQLite database (copy the returned database_id into wrangler.jsonc)
npx wrangler d1 create boli-db

# 3. Apply the database schema remotely
npx wrangler d1 migrations apply boli-db --remote

# 4. Add your free Groq API key as an encrypted Cloudflare secret
npx wrangler secret put GROQ_API_KEY

# 5. Deploy live!
npx wrangler deploy
```
Cloudflare will print your live `https://boli-uttarakhand.<your-subdomain>.workers.dev` URL that anyone can open 24/7—even when your computer is turned off.

---

## Free Public Hosting via Cloudflare Tunnel (Self-Hosted)

Share BOLI publicly over HTTPS at **$0/month** with zero code changes:

### Instant Public URL (No Cloudflare Account Needed)
With Docker:
```bash
docker compose --profile tunnel up --build
```
Or via `./start.sh` (install `cloudflared` once via `brew install cloudflared` if running without Docker):
```bash
./start.sh --public
```
Copy the `https://....trycloudflare.com` URL printed in your terminal and share it with anyone.

### Permanent Custom Domain (Free Cloudflare Zero Trust)
1. In **Cloudflare Zero Trust → Networks → Tunnels**, create a tunnel and copy its token.
2. Add a Public Hostname pointing `https://boli.yourdomain.com` to `http://boli:8000`.
3. Put `CLOUDFLARE_TUNNEL_TOKEN=<your-token>` in `.env` and run:
   ```bash
   docker compose --profile named-tunnel up --build
   ```

---

## Project Structure

```text
Boli/
├── app/
│   ├── main.py                 # FastAPI app & API routes
│   ├── config.py               # Application settings
│   ├── models/schemas.py       # Request/response schemas
│   ├── services/
│   │   ├── assistant.py        # End-to-end voice & text pipeline orchestrator
│   │   ├── dialect.py          # Garhwali, Kumaoni, Hindi, Hinglish & English engine
│   │   ├── llm.py              # LLM routing, Garhwali refinement & RAG fallback
│   │   ├── memory.py           # SQLite accounts, sessions & conversation history
│   │   ├── rag.py              # BM25 Uttarakhand knowledge base retriever
│   │   ├── stt.py              # Speech-to-Text pipeline
│   │   └── tts.py              # Text-to-Speech synthesis
│   └── static/                 # Frontend UI (index.html, styles.css, app.js, boli-logo.png)
├── data/knowledge_base.json    # Curated Uttarakhand knowledge base
├── worker/
│   ├── migrations/0001_init.sql # Cloudflare D1 schema
│   └── src/                    # Cloudflare Workers TypeScript edge API
├── tests/                      # Automated pytest suite
├── Dockerfile
├── docker-compose.yml
├── package.json
├── start.sh
├── tsconfig.json
└── wrangler.jsonc              # Cloudflare Workers + Static Assets + D1 config
```

---

## Contributing to the Knowledge Base

Want to add more Uttarakhand schemes, district-level details, or regional Garhwali/Kumaoni phrases?
1. Add a new entry to [data/knowledge_base.json](data/knowledge_base.json) following the existing schema (`id`, `category`, `title_hi`, `title_en`, `summary_hi`, `details_hi`, `keywords`, `region`, `source`).
2. Add dialect markers or query expansions in [app/services/dialect.py](app/services/dialect.py) if needed.
3. Run the test suite to verify everything passes:
   ```bash
   .venv/bin/pytest -v
   ```
