import { buildDialectInstruction, type DialectAnalysis, type DialectCode } from "./dialect";
import type { RetrievalHit } from "./rag";

export interface ChatTurn {
  role: string;
  content: string;
}

export interface LLMResult {
  text: string;
  provider: string;
}

const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/g;
const HINDI_LEAK_RE = /(?:\s+(?:है|हैं|था|थी|थे|हूँ|सकते हैं|मिलती है|होती है)(?:[।.,!?]|\s|$))/g;

export function resolvePrimaryProvider(env: Env): string {
  if (env.GROQ_API_KEY) return "groq";
  if (env.OPENROUTER_API_KEY) return "openrouter";
  if (env.GEMINI_API_KEY) return "gemini";
  return "fallback";
}

function buildSystemPrompt(
  dialectAnalysis: DialectAnalysis,
  hits: RetrievalHit[],
  isFirstTurn: boolean
): string {
  const dialectInstruction = buildDialectInstruction(dialectAnalysis.dialect);
  const introRule = isFirstTurn
    ? "- Since this is the very first message of the chat, you may start with a brief warm greeting ('पैलाग!' for Garhwali/Kumaoni, 'नमस्कार!' for Hindi/English), then answer directly."
    : "- THIS IS A FOLLOW-UP TURN: Do NOT introduce yourself ('मैं बोली हूँ' / 'मैं बोली छौं' / 'I am BOLI') and do NOT repeat 'पैलाग' or 'नमस्कार'. Jump straight into answering.";

  const ragSection = hits.length
    ? hits
        .map(
          (hit, idx) =>
            `[${idx + 1}] ${hit.document.title_hi} (${hit.document.title_en}) | Category: ${hit.document.category}\n` +
            `Summary: ${hit.document.summary_hi}\n` +
            `Details: ${hit.document.details_hi}\n` +
            `Source: ${hit.document.source}`
        )
        .join("\n\n")
    : "No exact local knowledge base entry matched; answer accurately using general Uttarakhand awareness and avoid inventing specific figures.";

  return (
    "You are BOLI (बोली), a warm, helpful AI voice assistant built for the people of Uttarakhand.\n\n" +
    `LANGUAGE & DIALECT RULE:\n${dialectInstruction}\n\n` +
    "CONVERSATION & VOICE RULES:\n" +
    `${introRule}\n` +
    "- Never repeat 'मैं बोली हूँ' or 'I am BOLI' in every message.\n" +
    "- Keep responses concise, natural, and easy to hear aloud (typically 3 to 5 sentences).\n" +
    "- Avoid complex Markdown tables, hashtags, or heavy symbols.\n" +
    "- Ground facts, amounts, and helpline numbers in the Reference Context below.\n\n" +
    `VERIFIED UTTARAKHAND REFERENCE CONTEXT:\n${ragSection}`
  );
}

function buildTurnDirective(
  dialect: DialectCode,
  dialectSwitched: boolean,
  isFirstTurn: boolean
): string {
  const noIntro = isFirstTurn ? "" : " अपना परिचय ('मैं बोली हूँ/छौं') बिल्कुल मत दो, सीधे उत्तर दो।";
  if (dialect === "garhwali") {
    const prefix = dialectSwitched ? "पिछली भाषा बदलो — " : "";
    return `[अति आवश्यक निर्देश: ${prefix}भले ही सवाल हिन्दी या अंग्रेज़ी में हो, पूरा उत्तर 100% शुद्ध गढ़वाली (Garhwali) में ही लिखो — 'है/हैं/था/हूँ/में/से/और' की जगह 'छ/छन/छौ/मा/बटि/अर/मिलदी छ/करी सकदा छन' प्रयोग करो।${noIntro}]`;
  }
  if (dialect === "kumaoni") {
    const prefix = dialectSwitched ? "पिछली भाषा बदलो — " : "";
    return `[अति आवश्यक निर्देश: ${prefix}भले ही सवाल हिन्दी या अंग्रेज़ी में हो, पूरा उत्तर 100% शुद्ध कुमाऊँनी (Kumaoni) में ही लिखो — 'है/हैं' की जगह 'छु/छन/छौ/मिलैं छ/कर सकछा/म्ये/बटि' प्रयोग करो।${noIntro}]`;
  }
  if (dialect === "english") {
    const sw = dialectSwitched
      ? "Switch immediately and reply strictly in English, ignoring earlier conversation language."
      : "Reply in clear English.";
    const intro = isFirstTurn ? "" : " Do not re-introduce yourself; answer directly.";
    return `[Instruction: ${sw}${intro}]`;
  }
  if (dialect === "hindi") {
    const sw = dialectSwitched ? "अब पिछली बोली छोड़कर सरल मानक हिन्दी में उत्तर दें।" : "";
    if (sw || noIntro) return `[निर्देश: ${sw}${noIntro}]`.trim();
  }
  return "";
}

async function callOpenAICompatible(
  url: string,
  apiKey: string,
  model: string,
  messages: ChatTurn[],
  providerName: string
): Promise<LLMResult> {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 900,
    }),
  });
  if (!resp.ok) {
    throw new Error(`${providerName} HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content ?? "";
  const content = raw.replace(THINK_TAG_RE, "").trim();
  if (!content) {
    throw new Error(`${providerName} returned empty content`);
  }
  return { text: content, provider: providerName };
}

async function callGemini(
  systemPrompt: string,
  history: ChatTurn[],
  userMessage: string,
  apiKey: string,
  model: string
): Promise<LLMResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const contents = history.map((turn) => ({
    role: turn.role === "assistant" ? "model" : "user",
    parts: [{ text: turn.content }],
  }));
  contents.push({ role: "user", parts: [{ text: userMessage }] });

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 900 },
    }),
  });
  if (!resp.ok) {
    throw new Error(`gemini HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("gemini returned empty content");
  return { text, provider: "gemini" };
}

function garhwaliPolish(text: string): string {
  const pairs: Array<[string, string]> = [
    ["उपलब्ध कराई जाती है", "दियी जांदी छ"],
    ["दी जाती है", "दियी जांदी छ"],
    ["बचता है", "बचदु छ"],
    ["मिलती है", "मिलदी छ"],
    ["मिलते हैं", "मिलद छन"],
    ["होती है", "हूंदी छ"],
    ["होता है", "हूंद छ"],
    ["किया जाता है", "करी जांद छ"],
    ["सकते हैं", "सकदा छन"],
    ["है।", "छ।"],
    ["हैं।", "छन।"],
    [" में ", " मा "],
    [" से ", " बटि "],
    [" और ", " अर "],
  ];
  let out = text;
  for (const [src, dst] of pairs) {
    out = out.split(src).join(dst);
  }
  return out;
}

function offlineRagFallback(
  dialectAnalysis: DialectAnalysis,
  hits: RetrievalHit[],
  isFirstTurn: boolean
): string {
  const greetings: Record<DialectCode, string> = {
    garhwali: "पैलाग! मैं बोली छौं — उत्तराखंड की आपणी आवाज सहायक।\n\n",
    kumaoni: "पैलाग! भलो छ? मैं बोली छूं — उत्तराखंड की आपकी मददगार।\n\n",
    hindi: "नमस्कार! मैं बोली हूँ — उत्तराखंड की आपकी एआई सहायक।\n\n",
    hinglish: "नमस्कार! मैं बोली हूँ — उत्तराखंड की आपकी एआई सहायक।\n\n",
    english: "Namaskar! I am BOLI, your AI voice assistant for Uttarakhand.\n\n",
  };
  const prefix = isFirstTurn ? greetings[dialectAnalysis.dialect] : "";

  if (hits.length > 0) {
    const top = hits[0].document;
    if (dialectAnalysis.dialect === "english") {
      return `${prefix}${top.title_en} (${top.title_hi}):\n${top.summary_hi}\n\n${top.details_hi}`;
    }
    const details = dialectAnalysis.dialect === "garhwali" ? garhwaliPolish(top.details_hi) : top.details_hi;
    return `${prefix}${top.title_hi}:\n${details}`;
  }

  if (dialectAnalysis.dialect === "english") {
    return `${prefix}You can ask me about Uttarakhand government schemes (Nanda Gaura, Atal Ayushman, Ghasyari, MSY, Homestay), hill farming (Mandua, Jhangora, horticulture), Char Dham Yatra, local festivals (Harela, Phool Dei, Igas), or emergency helplines (112, 108, 1905).`;
  }
  return `${prefix}आप मुझसे उत्तराखंड की सरकारी योजनाओं (नंदा गौरा, अटल आयुष्मान, घस्यारी, स्वरोजगार, होमस्टे), पहाड़ी खेती (मडुआ, झंगोरा, बागवानी), चार धाम यात्रा, लोक पर्व (हरेला, फूलदेई, इगास) या हेल्पलाइन नंबर (112, 108, 1905) के बारे में पूछ सकते हैं।`;
}

export async function generateReply(
  userMessage: string,
  dialectAnalysis: DialectAnalysis,
  hits: RetrievalHit[],
  history: ChatTurn[],
  env: Env,
  dialectSwitched = false
): Promise<LLMResult> {
  const isFirstTurn = history.length === 0;
  const systemPrompt = buildSystemPrompt(dialectAnalysis, hits, isFirstTurn);
  const directive = buildTurnDirective(dialectAnalysis.dialect, dialectSwitched, isFirstTurn);
  const augmentedUserMsg = directive ? `${userMessage}\n\n${directive}` : userMessage;

  const messages: ChatTurn[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: augmentedUserMsg },
  ];

  // Try Groq (primary + sibling models) -> OpenRouter -> Gemini -> RAG fallback
  if (env.GROQ_API_KEY) {
    const groqModels = [...new Set([env.GROQ_LLM_MODEL || "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"])];
    for (const model of groqModels) {
      try {
        const res = await callOpenAICompatible(
          "https://api.groq.com/openai/v1/chat/completions",
          env.GROQ_API_KEY,
          model,
          messages,
          "groq"
        );
        const leaks = res.text.match(HINDI_LEAK_RE) ?? [];
        if (dialectAnalysis.dialect === "garhwali" && leaks.length >= 2) {
          try {
            const refined = await callOpenAICompatible(
              "https://api.groq.com/openai/v1/chat/completions",
              env.GROQ_API_KEY,
              model,
              [
                { role: "system", content: systemPrompt },
                {
                  role: "user",
                  content:
                    "इस उत्तर में मानक हिन्दी के शब्द ('है/हैं/मिलती है/सकते हैं') आ गए हैं। इसे बिना तथ्य बदले 100% शुद्ध गढ़वाली भाषा में लिखो ('छ/छन/छौ', 'मिलदी छ', 'करी सकदा छन', 'मा', 'बटि', 'नौनी', 'अर', 'ई') और अपना परिचय मत जोड़ो:\n\n" +
                    res.text,
                },
              ],
              "groq"
            );
            if (refined.text) return refined;
          } catch {
            return { text: garhwaliPolish(res.text), provider: "groq" };
          }
        }
        return res;
      } catch (err) {
        console.error(JSON.stringify({ message: "groq model failed", model, error: String(err) }));
      }
    }
  }

  if (env.OPENROUTER_API_KEY) {
    try {
      return await callOpenAICompatible(
        "https://openrouter.ai/api/v1/chat/completions",
        env.OPENROUTER_API_KEY,
        env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
        messages,
        "openrouter"
      );
    } catch (err) {
      console.error(JSON.stringify({ message: "openrouter failed", error: String(err) }));
    }
  }

  if (env.GEMINI_API_KEY) {
    try {
      return await callGemini(
        systemPrompt,
        history,
        augmentedUserMsg,
        env.GEMINI_API_KEY,
        env.GEMINI_MODEL || "gemini-2.5-flash"
      );
    } catch (err) {
      console.error(JSON.stringify({ message: "gemini failed", error: String(err) }));
    }
  }

  return {
    text: offlineRagFallback(dialectAnalysis, hits, isFirstTurn),
    provider: "fallback",
  };
}
