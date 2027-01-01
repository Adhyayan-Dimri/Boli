export type DialectCode = "garhwali" | "kumaoni" | "hindi" | "hinglish" | "english";

export interface DialectAnalysis {
  dialect: DialectCode;
  confidence: number;
  matched_markers: string[];
  normalized_query: string;
  response_language_label: string;
}

export const DIALECT_LABELS: Record<DialectCode, string> = {
  garhwali: "गढ़वाली (Garhwali)",
  kumaoni: "कुमाऊँनी (Kumaoni)",
  hindi: "हिन्दी (Hindi)",
  hinglish: "हिन्दी / बोलचाल (Hinglish)",
  english: "English",
};

const GARHWALI_MARKERS = new Set([
  "बल", "कख", "क्यां", "कनु", "कनी", "कथगा", "कतगा", "मी", "मि", "तुम", "तुमरो", "तुमर",
  "हमरो", "हमर", "छ", "छौ", "छन", "छा", "छौं", "रौ", "रया", "ह्वे", "ह्वै", "हूंद", "करनु",
  "जाणु", "आणु", "बोलण", "मिलदी", "मिलदु", "मिलद", "भुला", "भुली", "दाज्यू", "ब्वारी",
  "ब्वे", "बुबा", "नान", "स्यो", "नौनी", "नौना", "च्येली", "च्याला", "पैलाग", "भलो",
  "स्याबास", "डांडा", "कांडा", "गदेरा", "खाल", "धार", "पाणी", "घाम", "ह्यूं", "मंडाण",
  "कौथिग", "बग्वाल", "इगास", "चैत", "अफू", "कैक", "जख", "तख", "इख", "उख", "तैं", "थैं",
  "बटि", "बटी", "मा", "कू", "अर",
  "kakh", "kyan", "kanu", "kani", "kathga", "bhula", "bhuli", "bwari", "dajyu",
  "chh", "chhau", "chhan", "kauthig", "mandan", "igas", "pailaag", "pailag",
  "danda", "kanda", "gadera", "pani", "nauni", "nauna", "hwe", "jaanu", "aanu",
]);

const KUMAONI_MARKERS = new Set([
  "छु", "छू", "छन", "छौ", "छी", "कतु", "कतुक", "कैले", "कैथें", "किले", "कसिक",
  "कशे", "मि", "म्यर", "तुमर", "हमार", "तुम", "हम", "उ", "व",
  "आमा", "बूबू", "ईजा", "बाजू", "दाज्यू", "दिदी", "भुली", "पैलाग", "भल", "भलो",
  "गोठ", "पधान", "पधानी", "ब्या", "झोड़ा", "चांचरी", "ऐपण", "हरेला", "घुघुतिया",
  "करुलो", "जालो", "आलो", "खाणो", "पाणी", "डाना", "काना", "धौला", "नौला",
  "अधे", "तभे", "जबे", "कबे", "कै",
  "katu", "katuk", "kaile", "kaithe", "kasik", "kashe", "chhu", "chhan", "myar",
  "tumar", "hamar", "aama", "bubu", "ija", "eja", "baju", "jhora", "chanchari",
  "aipan", "harela", "ghughutiya", "karulo", "jaalo", "aalo", "naula", "bhal",
]);

const UTTARAKHAND_SHARED = new Set([
  "पैलाग", "दाज्यू", "भुला", "भुली", "भलो", "पाणी", "नौला", "उत्तराखंड",
  "गढ़वाल", "कुमाऊँ", "पहाड़", "मडुआ", "झंगोरा", "घस्यारी", "चार धाम",
  "pailaag", "pailag", "dajyu", "uttarakhand", "garhwal", "kumaon", "pahad",
]);

const HINGLISH_MARKERS = new Set([
  "kya", "kaise", "kahan", "kab", "kyon", "kyu", "hai", "hain", "ho", "tha",
  "mein", "mujhe", "ko", "ke", "ka", "ki", "se", "par", "aur", "yojana", "sarkar",
  "kheti", "paani", "pani", "ghar", "madad", "batao", "bataiye", "jaankari",
  "jankari", "chahiye", "chahte", "aap", "hum", "mera", "meri", "hamara",
  "paisa", "beej", "fasal", "yatra", "gaav", "gaon", "karein", "karna",
]);

const DIALECT_SEARCH_EXPANSIONS: Record<string, string> = {
  "पाणी": "पानी जल नौला धारा",
  "नौला": "पानी जल संरक्षण नौला धारा",
  "डांडा": "पहाड़ पर्वत खेती जंगल",
  "कांडा": "पहाड़ जंगल चारा",
  "भुला": "भाई युवा स्वरोजगार",
  "नौनी": "बेटी बालिका नंदा गौरा",
  "च्येली": "बेटी बालिका नंदा गौरा",
  "बिटिया": "बेटी बालिका नंदा गौरा",
  "घास": "घस्यारी चारा पशु",
  "पशु": "गाय भैंस घस्यारी चारा",
  "खेती": "कृषि मडुआ झंगोरा बागवानी",
  "कोदा": "मडुआ रागी मोटा अनाज",
  "दवाई": "अस्पताल इलाज अटल आयुष्मान",
  "बीमारी": "अस्पताल इलाज अटल आयुष्मान 108",
  "अस्पताल": "इलाज आयुष्मान 108",
  "धंधा": "स्वरोजगार लोन व्यापार MSY",
  "काम": "स्वरोजगार रोजगार योजना",
  "घूमण": "पर्यटन यात्रा चार धाम होमस्टे",
  "धाम": "चार धाम बद्रीनाथ केदारनाथ गंगोत्री यमुनोत्री",
  "रुपया": "आर्थिक सहायता योजना अनुदान सब्सिडी",
  "पैसा": "आर्थिक सहायता योजना अनुदान सब्सिडी लोन",
  "kakh": "कहां स्थान",
  "mandua": "मडुआ रागी",
  "koda": "मडुआ कोदा",
  "ghasyari": "घस्यारी चारा",
  "homestay": "होमस्टे गृह आवास",
  "yojana": "योजना सरकारी स्कीम",
  "kheti": "खेती कृषि बागवानी",
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const TOKEN_RE = /[\p{L}\p{N}_]+/gu;

export function tokenizeText(text: string): string[] {
  return (text.match(TOKEN_RE) ?? []).map((t) => t.toLowerCase());
}

export function detectDialect(text: string): DialectAnalysis {
  const cleaned = text.trim();
  const tokens = tokenizeText(cleaned);
  const hasDevanagari = DEVANAGARI_RE.test(cleaned);

  const garhwaliHits = tokens.filter((t) => GARHWALI_MARKERS.has(t));
  const kumaoniHits = tokens.filter((t) => KUMAONI_MARKERS.has(t));
  const hinglishHits = tokens.filter((t) => HINGLISH_MARKERS.has(t));

  const garhwaliExcl = garhwaliHits.filter((t) => !KUMAONI_MARKERS.has(t));
  const kumaoniExcl = kumaoniHits.filter((t) => !GARHWALI_MARKERS.has(t));

  let gScore = garhwaliExcl.length * 2.0 + (garhwaliHits.length - garhwaliExcl.length) * 0.7;
  let kScore = kumaoniExcl.length * 2.0 + (kumaoniHits.length - kumaoniExcl.length) * 0.7;

  const lowered = cleaned.toLowerCase();
  if (cleaned.includes("गढ़वाली") || lowered.includes("garhwali")) gScore += 4.0;
  if (cleaned.includes("कुमाऊँनी") || cleaned.includes("कुमाऊनी") || lowered.includes("kumaoni")) kScore += 4.0;

  let dialect: DialectCode;
  let confidence: number;
  let matched: string[];

  if (gScore > kScore && gScore >= 1.5) {
    dialect = "garhwali";
    matched = [...new Set(garhwaliHits)];
    confidence = Math.min(0.95, 0.55 + 0.1 * gScore);
  } else if (kScore > gScore && kScore >= 1.5) {
    dialect = "kumaoni";
    matched = [...new Set(kumaoniHits)];
    confidence = Math.min(0.95, 0.55 + 0.1 * kScore);
  } else if (hasDevanagari) {
    dialect = "hindi";
    matched = [...new Set(tokens.filter((t) => UTTARAKHAND_SHARED.has(t)))];
    confidence = 0.85;
  } else if (hinglishHits.length >= 1) {
    dialect = "hinglish";
    matched = [...new Set([...hinglishHits, ...tokens.filter((t) => UTTARAKHAND_SHARED.has(t))])];
    confidence = Math.min(0.9, 0.6 + 0.08 * matched.length);
  } else {
    dialect = "english";
    matched = [];
    confidence = 0.75;
  }

  const extraTerms = tokens
    .filter((t) => t in DIALECT_SEARCH_EXPANSIONS)
    .map((t) => DIALECT_SEARCH_EXPANSIONS[t]);
  const normalized_query = `${cleaned} ${extraTerms.join(" ")}`.trim();

  return {
    dialect,
    confidence: Number(confidence.toFixed(2)),
    matched_markers: matched,
    normalized_query,
    response_language_label: DIALECT_LABELS[dialect],
  };
}

export function buildDialectInstruction(dialect: DialectCode): string {
  if (dialect === "garhwali") {
    return (
      "MANDATORY LANGUAGE: PURE GARHWALI (शुद्ध गढ़वाली) — NEVER STANDARD HINDI OR ENGLISH.\n" +
      "Even if the user asks in English or Hindi, you MUST translate your entire answer into natural, idiomatic Garhwali (Devanagari script).\n\n" +
      "STRICT HINDI-TO-GARHWALI GRAMMAR CONVERSION (FOLLOW EVERY RULE):\n" +
      "- NEVER use Hindi auxiliaries: 'है', 'हैं', 'था', 'थी', 'थे', 'हूँ', 'होता है', 'होती है', 'मिलती है', 'सकते हैं'.\n" +
      "- ALWAYS use Garhwali verbs & auxiliaries: 'छ', 'छन', 'छौं', 'छौ', 'हूंद छ', 'मिलदी छ', 'मिलद छन', 'बणद छन', 'करणु छ', 'करी सकदा छन'.\n" +
      "- Postpositions: 'में' -> 'मा', 'से' -> 'बटि', 'को/के लिए' -> 'तैं/थैं/कू', 'का/की/के' -> 'कु/की/का', 'और' -> 'अर', 'यह/ये' -> 'यो/ई'.\n" +
      "- Nouns & pronouns: 'मैं' -> 'मी/मि', 'मेरा' -> 'म्यरो', 'हमारा' -> 'हमरो', 'तुम्हारा/आपका' -> 'तुमरो/तुमरी', 'बेटी' -> 'नौनी/च्येली', 'कहाँ' -> 'कख', 'कैसे' -> 'कनु/कनी', 'पाणी', 'डांडा-कांडा'.\n\n" +
      "FEW-SHOT GARHWALI EXAMPLES:\n" +
      "Example 1:\n" +
      "User (English): Tell me about Nanda Gaura scheme.\n" +
      "BOLI (Garhwali): नंदा गौरा योजना उत्तराखंड सरकार की बड़ी भली योजना छ। ई योजना मा हमर पहाड़ का स्थायी निवासी परिवारूं की नौनी (बेटी) का जनम पर ₹11,000 अर 12वीं पास करी 18 साल की उमर पूरी होण पर आगे की पढ़ाई कू ₹51,000 की आर्थिक मदद मिलदी छ। तुम नजदीकी आंगनवाड़ी केंद्र या CSC बटि ईकु आवेदन करी सकदा छन।\n\n" +
      "Example 2:\n" +
      "User (Hindi): पहाड़ों में मडुआ की खेती कैसे होती है?\n" +
      "BOLI (Garhwali): हमर डांडा-कांडा मा मडुआ (कोदा) अर झंगोरा खरीफ की मुख्य फसल छन। मई-जून का मैना मा यूंकी बुवाई हूंद छ अर सितंबर-अक्टूबर मा कटाई करी जांदी छ। यूं फसलों तैं कम पाणी की जरूरत पड़दी छ, अर सरकार सहकारी समिति (MPACS) बटि मडुआ की MSP पर खरीद भी करदी छ।"
    );
  }
  if (dialect === "kumaoni") {
    return (
      "MANDATORY LANGUAGE: PURE KUMAONI (शुद्ध कुमाऊँनी) — NEVER STANDARD HINDI OR ENGLISH.\n" +
      "Even if the user asks in English or Hindi, you MUST answer strictly in natural Kumaoni (Devanagari script).\n" +
      "ALWAYS use Kumaoni forms: 'छु/छू', 'छन', 'छौ', 'हूंछ', 'मिलैं छ', 'कर सकछा', 'म्ये', 'बटि/है', 'कैं/कैथें', 'मि/म्यर', 'तुम/तुमर', 'हमार', 'कतु', 'कैले'.\n\n" +
      "EXAMPLE KUMAONI:\n" +
      "User: Tell me about Ghasyari scheme.\n" +
      "BOLI: घस्यारी कल्याण योजना म्ये पहाड़ की ईजा-भुली लोगों कैं जंगल बटि घास ल्हाण की तकलीफ है बचाण कैं सस्तो अर पौष्टिक पशु चारा (साइलेज) मिलैं छ। तुमर परिवार नजदीकी सहकारी समिति (MPACS) म्ये जाइबेर यौ योजना कु लाभ ले सकैं छ।"
    );
  }
  if (dialect === "hinglish") {
    return (
      "The user wrote in Hinglish (Romanized Hindi/pahadi). Reply in clean, simple Hindi " +
      "(Devanagari script) so both reading and voice playback sound natural and clear."
    );
  }
  if (dialect === "english") {
    return (
      "MANDATORY LANGUAGE: ENGLISH.\n" +
      "Even if the knowledge context is in Hindi, translate and answer completely in clear, friendly English."
    );
  }
  return "MANDATORY LANGUAGE: STANDARD HINDI (सरल मानक हिन्दी). Answer in warm, natural, simple Hindi (Devanagari script).";
}
