import {
  DIALECT_LABELS,
  detectDialect,
  type DialectAnalysis,
  type DialectCode,
} from "./dialect";
import { generateReply, resolvePrimaryProvider, type ChatTurn } from "./llm";
import { getAllKnowledgeDocs, searchKnowledgeBase } from "./rag";
import { transcribeAudio } from "./stt";
import { synthesizeSpeechDataUrl } from "./tts";

// In-memory ephemeral history for temporary chats (never written to D1).
const ephemeralHistory = new Map<string, ChatTurn[]>();
const ephemeralDialect = new Map<string, DialectCode>();

function isValidDialect(value: unknown): value is DialectCode {
  return (
    value === "garhwali" ||
    value === "kumaoni" ||
    value === "hindi" ||
    value === "hinglish" ||
    value === "english"
  );
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function getDbHistory(
  db: D1Database,
  userId: string,
  maxTurns: number
): Promise<{ history: ChatTurn[]; lastDialect: string | null }> {
  const limit = Math.max(1, maxTurns) * 2;
  const { results } = await db
    .prepare(
      "SELECT role, content, dialect FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT ?"
    )
    .bind(userId, limit)
    .all<{ role: string; content: string; dialect: string }>();

  const rows = results ?? [];
  const lastDialect = rows.length > 0 ? rows[0].dialect : null;
  const history = [...rows]
    .reverse()
    .map((r) => ({ role: r.role, content: r.content }));
  return { history, lastDialect };
}

async function getPreferredDialect(
  db: D1Database,
  userId: string
): Promise<string | null> {
  const row = await db
    .prepare("SELECT preferred_dialect FROM user_preferences WHERE user_id = ?")
    .bind(userId)
    .first<{ preferred_dialect: string | null }>();
  return row?.preferred_dialect ?? null;
}

async function setPreferredDialect(
  db: D1Database,
  userId: string,
  dialect: string | null
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO user_preferences (user_id, preferred_dialect)
       VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         preferred_dialect = excluded.preferred_dialect,
         updated_at = CURRENT_TIMESTAMP`
    )
    .bind(userId, dialect)
    .run();
}

async function savePersistentExchange(
  db: D1Database,
  params: {
    userId: string;
    accountId: string | null;
    userText: string;
    assistantText: string;
    dialect: DialectCode;
    dialectLabel: string;
    isVoice: boolean;
    sources: Array<{ id: string; title: string; category: string }>;
  }
): Promise<void> {
  await db.batch([
    db
      .prepare("INSERT INTO messages (user_id, role, content, dialect) VALUES (?, 'user', ?, ?)")
      .bind(params.userId, params.userText, params.dialect),
    db
      .prepare("INSERT INTO messages (user_id, role, content, dialect) VALUES (?, 'assistant', ?, ?)")
      .bind(params.userId, params.assistantText, params.dialect),
  ]);

  if (!params.accountId) return;

  const title =
    params.userText.length > 44
      ? `${params.userText.slice(0, 44)}…`
      : params.userText || "New Chat";

  const existing = await db
    .prepare("SELECT session_id FROM chat_sessions WHERE session_id = ?")
    .bind(params.userId)
    .first<{ session_id: string }>();

  if (existing) {
    await db
      .prepare(
        "UPDATE chat_sessions SET dialect = ?, updated_at = CURRENT_TIMESTAMP WHERE session_id = ? AND account_id = ?"
      )
      .bind(params.dialect, params.userId, params.accountId)
      .run();
  } else {
    await db
      .prepare(
        "INSERT INTO chat_sessions (session_id, account_id, title, dialect) VALUES (?, ?, ?, ?)"
      )
      .bind(params.userId, params.accountId, title, params.dialect)
      .run();
  }

  await db.batch([
    db
      .prepare(
        "INSERT INTO session_messages (session_id, role, content, dialect_label, is_voice, sources_json) VALUES (?, 'user', ?, '', ?, '[]')"
      )
      .bind(params.userId, params.userText, params.isVoice ? 1 : 0),
    db
      .prepare(
        "INSERT INTO session_messages (session_id, role, content, dialect_label, is_voice, sources_json) VALUES (?, 'assistant', ?, ?, 0, ?)"
      )
      .bind(
        params.userId,
        params.assistantText,
        params.dialectLabel,
        JSON.stringify(params.sources)
      ),
  ]);
}

async function processConversationTurn(
  env: Env,
  params: {
    text: string;
    userId: string;
    accountId: string | null;
    temporary: boolean;
    preferredDialect: DialectCode | null;
    includeAudio: boolean;
    sttProviderOverride?: string;
  }
) {
  let cleaned = params.text.trim();
  const maxTurns = Number(env.MAX_HISTORY_TURNS || "8") || 8;

  if (["/reset", "reset", "नया शुरू"].includes(cleaned.toLowerCase())) {
    if (params.temporary) {
      ephemeralHistory.delete(params.userId);
      ephemeralDialect.delete(params.userId);
    } else {
      await env.BOLI_DB.batch([
        env.BOLI_DB.prepare("DELETE FROM messages WHERE user_id = ?").bind(params.userId),
        env.BOLI_DB.prepare("DELETE FROM user_preferences WHERE user_id = ?").bind(params.userId),
      ]);
    }
    cleaned = "नमस्कार, शुरू से मदद करें।";
  }

  let analysis: DialectAnalysis = detectDialect(cleaned);
  const savedPref = params.temporary
    ? null
    : await getPreferredDialect(env.BOLI_DB, params.userId);

  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  const chosenDialect =
    params.preferredDialect ??
    (isValidDialect(savedPref) && wordCount <= 2 ? savedPref : null);

  if (params.preferredDialect && !params.temporary) {
    await setPreferredDialect(env.BOLI_DB, params.userId, params.preferredDialect);
  }

  if (chosenDialect && chosenDialect !== analysis.dialect) {
    analysis = {
      ...analysis,
      dialect: chosenDialect,
      response_language_label: DIALECT_LABELS[chosenDialect],
    };
  }

  const hits = searchKnowledgeBase(analysis.normalized_query, 2);

  let history: ChatTurn[] = [];
  let prevDialect: string | null = null;

  if (params.temporary) {
    history = (ephemeralHistory.get(params.userId) ?? []).slice(-(maxTurns * 2));
    prevDialect = ephemeralDialect.get(params.userId) ?? null;
  } else {
    const dbState = await getDbHistory(env.BOLI_DB, params.userId, maxTurns);
    history = dbState.history;
    prevDialect = dbState.lastDialect;
  }

  const dialectSwitched = Boolean(prevDialect && prevDialect !== analysis.dialect);

  const llmResult = await generateReply(
    cleaned,
    analysis,
    hits,
    history,
    env,
    dialectSwitched
  );

  const sources = hits.map((h) => ({
    id: h.document.id,
    title: h.document.title_hi,
    category: h.document.category,
  }));

  if (params.temporary) {
    const turns = ephemeralHistory.get(params.userId) ?? [];
    turns.push({ role: "user", content: cleaned });
    turns.push({ role: "assistant", content: llmResult.text });
    ephemeralHistory.set(params.userId, turns.slice(-(maxTurns * 2)));
    ephemeralDialect.set(params.userId, analysis.dialect);
    if (ephemeralHistory.size > 100) {
      const oldest = ephemeralHistory.keys().next().value;
      if (oldest) {
        ephemeralHistory.delete(oldest);
        ephemeralDialect.delete(oldest);
      }
    }
  } else {
    await savePersistentExchange(env.BOLI_DB, {
      userId: params.userId,
      accountId: params.accountId,
      userText: cleaned,
      assistantText: llmResult.text,
      dialect: analysis.dialect,
      dialectLabel: analysis.response_language_label,
      isVoice: Boolean(params.sttProviderOverride),
      sources,
    });
  }

  let audioUrl: string | null = null;
  let audioMime: string | null = null;
  let ttsProvider = "disabled";

  if (params.includeAudio) {
    try {
      const lang = analysis.dialect === "english" ? "en" : "hi";
      const tts = await synthesizeSpeechDataUrl(llmResult.text, lang);
      if (tts) {
        audioUrl = tts.audioUrl;
        audioMime = tts.mimeType;
        ttsProvider = tts.provider;
      }
    } catch (err) {
      console.error(JSON.stringify({ message: "tts failed", error: String(err) }));
    }
  }

  return {
    user_id: params.userId,
    input_text: cleaned,
    detected_dialect: analysis.dialect,
    dialect_label: analysis.response_language_label,
    dialect_confidence: analysis.confidence,
    reply_text: llmResult.text,
    audio_url: audioUrl,
    audio_mime_type: audioMime,
    sources,
    providers_used: {
      stt: params.sttProviderOverride ?? "text",
      llm: llmResult.provider,
      tts: ttsProvider,
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    console.log(
      JSON.stringify({
        message: "incoming request",
        method: request.method,
        path: pathname,
      })
    );

    try {
      // Rewrite /static/* to the root of ASSETS (./app/static)
      if (pathname.startsWith("/static/")) {
        const assetUrl = new URL(request.url);
        assetUrl.pathname = pathname.replace(/^\/static/, "");
        return env.ASSETS.fetch(new Request(assetUrl, request));
      }

      if (pathname === "/health" && request.method === "GET") {
        return Response.json({
          status: "ok",
          app_name: env.APP_NAME || "BOLI",
          environment: env.APP_ENV || "production",
          knowledge_base_docs: getAllKnowledgeDocs().length,
          providers: {
            stt: env.GROQ_API_KEY ? "groq" : "mock",
            llm: resolvePrimaryProvider(env),
            tts: "gtts-edge",
          },
        });
      }

      if (pathname === "/api/topics" && request.method === "GET") {
        const topics = getAllKnowledgeDocs().map((doc) => ({
          id: doc.id,
          category: doc.category,
          title_hi: doc.title_hi,
          title_en: doc.title_en,
          summary_hi: doc.summary_hi,
        }));
        return Response.json({ count: topics.length, topics });
      }

      if (pathname === "/api/chat" && request.method === "POST") {
        const body = (await request.json()) as {
          message?: string;
          user_id?: string;
          account_id?: string | null;
          temporary?: boolean;
          preferred_dialect?: string | null;
          include_audio?: boolean;
        };
        const msg = (body.message ?? "").trim();
        if (!msg || msg.length > 2000) {
          return Response.json({ detail: "Invalid message length" }, { status: 400 });
        }

        const result = await processConversationTurn(env, {
          text: msg,
          userId: body.user_id || "web-user",
          accountId: body.account_id || null,
          temporary: Boolean(body.temporary),
          preferredDialect: isValidDialect(body.preferred_dialect)
            ? body.preferred_dialect
            : null,
          includeAudio: body.include_audio !== false,
        });
        return Response.json(result);
      }

      if (pathname === "/api/voice" && request.method === "POST") {
        const form = await request.formData();
        const audio = form.get("audio");
        if (!(audio instanceof File) || audio.size === 0) {
          return Response.json({ detail: "Uploaded audio file is empty" }, { status: 400 });
        }
        if (audio.size > 16 * 1024 * 1024) {
          return Response.json({ detail: "Audio exceeds 16 MB limit" }, { status: 413 });
        }

        const stt = await transcribeAudio(audio, env);
        const text = stt.text || "मुझे आवाज साफ नहीं सुनाई दी, कृपया दोबारा बोलिए।";
        const prefRaw = form.get("preferred_dialect");
        const accountRaw = form.get("account_id");
        const tempRaw = form.get("temporary");
        const includeRaw = form.get("include_audio");
        const userRaw = form.get("user_id");

        const result = await processConversationTurn(env, {
          text,
          userId: typeof userRaw === "string" && userRaw ? userRaw : "web-user",
          accountId: typeof accountRaw === "string" && accountRaw ? accountRaw : null,
          temporary: tempRaw === "true",
          preferredDialect: isValidDialect(prefRaw) ? prefRaw : null,
          includeAudio: includeRaw !== "false",
          sttProviderOverride: stt.provider,
        });
        return Response.json(result);
      }

      if (pathname === "/api/auth/login" && request.method === "POST") {
        const body = (await request.json()) as {
          identifier?: string;
          display_name?: string | null;
        };
        const identifier = (body.identifier ?? "").trim().toLowerCase();
        if (identifier.length < 2 || identifier.length > 80) {
          return Response.json({ detail: "Identifier must be 2-80 chars" }, { status: 400 });
        }
        const displayName = (body.display_name || body.identifier || "").trim().slice(0, 60) || "User";
        const accountId = `acct-${(await sha256Hex(identifier)).slice(0, 16)}`;

        const existing = await env.BOLI_DB.prepare(
          "SELECT account_id, identifier, display_name FROM accounts WHERE identifier = ?"
        )
          .bind(identifier)
          .first<{ account_id: string; identifier: string; display_name: string }>();

        let account = existing;
        if (existing) {
          if (body.display_name && body.display_name.trim()) {
            await env.BOLI_DB.prepare(
              "UPDATE accounts SET display_name = ? WHERE account_id = ?"
            )
              .bind(displayName, existing.account_id)
              .run();
            account = { ...existing, display_name: displayName };
          }
        } else {
          await env.BOLI_DB.prepare(
            "INSERT INTO accounts (account_id, identifier, display_name) VALUES (?, ?, ?)"
          )
            .bind(accountId, identifier, displayName)
            .run();
          account = { account_id: accountId, identifier, display_name: displayName };
        }

        const { results } = await env.BOLI_DB.prepare(
          "SELECT session_id, title, dialect, updated_at FROM chat_sessions WHERE account_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 40"
        )
          .bind(account!.account_id)
          .all();

        return Response.json({ ...account, sessions: results ?? [] });
      }

      if (pathname === "/api/sessions" && request.method === "GET") {
        const accountId = url.searchParams.get("account_id") ?? "";
        if (!accountId) {
          return Response.json({ detail: "account_id required" }, { status: 400 });
        }
        const { results } = await env.BOLI_DB.prepare(
          "SELECT session_id, title, dialect, updated_at FROM chat_sessions WHERE account_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 40"
        )
          .bind(accountId)
          .all();
        return Response.json({ sessions: results ?? [] });
      }

      const messagesMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/);
      if (messagesMatch && request.method === "GET") {
        const sessionId = decodeURIComponent(messagesMatch[1]);
        const accountId = url.searchParams.get("account_id") ?? "";
        const sess = await env.BOLI_DB.prepare(
          "SELECT session_id, title, dialect FROM chat_sessions WHERE session_id = ? AND account_id = ?"
        )
          .bind(sessionId, accountId)
          .first<{ session_id: string; title: string; dialect: string }>();

        if (!sess) {
          return Response.json({ detail: "Session not found" }, { status: 404 });
        }

        const { results } = await env.BOLI_DB.prepare(
          "SELECT role, content, dialect_label, is_voice, sources_json FROM session_messages WHERE session_id = ? ORDER BY id ASC"
        )
          .bind(sessionId)
          .all<{
            role: string;
            content: string;
            dialect_label: string;
            is_voice: number;
            sources_json: string;
          }>();

        const messages = (results ?? []).map((r) => ({
          role: r.role,
          text: r.content,
          dialectLabel: r.dialect_label,
          isVoice: Boolean(r.is_voice),
          sources: JSON.parse(r.sources_json || "[]"),
        }));

        return Response.json({
          session_id: sess.session_id,
          title: sess.title,
          dialect: sess.dialect,
          messages,
        });
      }

      const deleteMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
      if (deleteMatch && request.method === "DELETE") {
        const sessionId = decodeURIComponent(deleteMatch[1]);
        const accountId = url.searchParams.get("account_id") ?? "";
        const res = await env.BOLI_DB.prepare(
          "DELETE FROM chat_sessions WHERE session_id = ? AND account_id = ?"
        )
          .bind(sessionId, accountId)
          .run();

        if (!res.meta.changes) {
          return Response.json({ detail: "Session not found" }, { status: 404 });
        }
        await env.BOLI_DB.batch([
          env.BOLI_DB.prepare("DELETE FROM session_messages WHERE session_id = ?").bind(sessionId),
          env.BOLI_DB.prepare("DELETE FROM messages WHERE user_id = ?").bind(sessionId),
        ]);
        return Response.json({ status: "deleted", session_id: sessionId });
      }

      const resetMatch = pathname.match(/^\/api\/reset\/([^/]+)$/);
      if (resetMatch && request.method === "POST") {
        const userId = decodeURIComponent(resetMatch[1]);
        ephemeralHistory.delete(userId);
        ephemeralDialect.delete(userId);
        await env.BOLI_DB.batch([
          env.BOLI_DB.prepare("DELETE FROM messages WHERE user_id = ?").bind(userId),
          env.BOLI_DB.prepare("DELETE FROM user_preferences WHERE user_id = ?").bind(userId),
        ]);
        return Response.json({ status: "cleared", user_id: userId });
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          path: pathname,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return Response.json({ detail: "Internal server error" }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
