"""Uttarakhand dialect detection and query normalization (Garhwali, Kumaoni, Hindi, Hinglish)."""

import re
from app.models.schemas import DialectAnalysis, DialectCode

GARHWALI_MARKERS = {
    # Devanagari
    "बल", "कख", "क्यां", "कनु", "कनी", "कथगा", "कतगा", "मी", "मि", "तुम", "तुमरो", "तुमर",
    "हमरो", "हमर", "छ", "छौ", "छन", "छा", "छौं", "रौ", "रया", "ह्वे", "ह्वै", "हूंद", "करनु",
    "जाणु", "आणु", "बोलण", "मिलदी", "मिलदु", "मिलद", "भुला", "भुली", "दाज्यू", "ब्वारी",
    "ब्वे", "बुबा", "नान", "स्यो", "नौनी", "नौना", "च्येली", "च्याला", "पैलाग", "भलो",
    "स्याबास", "डांडा", "कांडा", "गदेरा", "खाल", "धार", "पाणी", "घाम", "ह्यूं", "मंडाण",
    "कौथिग", "बग्वाल", "इगास", "चैत", "अफू", "कैक", "जख", "तख", "इख", "उख", "तैं", "थैं",
    "बटि", "बटी", "मा", "कू", "अर",
    # Romanized
    "kakh", "kyan", "kanu", "kani", "kathga", "bhula", "bhuli", "bwari", "dajyu",
    "chh", "chhau", "chhan", "kauthig", "mandan", "igas", "pailaag", "pailag",
    "danda", "kanda", "gadera", "pani", "nauni", "nauna", "hwe", "jaanu", "aanu",
}

KUMAONI_MARKERS = {
    # Devanagari
    "छु", "छू", "छन", "छौ", "छी", "कतु", "कतुक", "कैले", "कैथें", "किले", "कसिक",
    "कशे", "मि", "म्यर", "तुमर", "हमार", "तुम", "हम", "उ", "व",
    "आमा", "बूबू", "ईजा", "बाजू", "दाज्यू", "दिदी", "भुली", "पैलाग", "भल", "भलो",
    "गोठ", "पधान", "पधानी", "ब्या", "झोड़ा", "चांचरी", "ऐपण", "हरेला", "घुघुतिया",
    "करुलो", "जालो", "आलो", "खाणो", "पाणी", "डाना", "काना", "धौला", "नौला",
    "अधे", "तभे", "जबे", "कबे", "कै",
    # Romanized
    "katu", "katuk", "kaile", "kaithe", "kasik", "kashe", "chhu", "chhan", "myar",
    "tumar", "hamar", "aama", "bubu", "ija", "eja", "baju", "jhora", "chanchari",
    "aipan", "harela", "ghughutiya", "karulo", "jaalo", "aalo", "naula", "bhal",
}

UTTARAKHAND_SHARED = {
    "पैलाग", "दाज्यू", "भुला", "भुली", "भलो", "पाणी", "नौला", "उत्तराखंड",
    "गढ़वाल", "कुमाऊँ", "पहाड़", "मडुआ", "झंगोरा", "घस्यारी", "चार धाम",
    "pailaag", "pailag", "dajyu", "uttarakhand", "garhwal", "kumaon", "pahad",
}

HINGLISH_MARKERS = {
    "kya", "kaise", "kahan", "kab", "kyon", "kyu", "hai", "hain", "ho", "tha",
    "mein", "mujhe", "ko", "ke", "ka", "ki", "se", "par", "aur", "yojana", "sarkar",
    "kheti", "paani", "pani", "ghar", "madad", "batao", "bataiye", "jaankari",
    "jankari", "chahiye", "chahte", "aap", "hum", "mera", "meri", "hamara",
    "paisa", "beej", "fasal", "yatra", "gaav", "gaon", "karein", "karna",
}

DIALECT_SEARCH_EXPANSIONS: dict[str, str] = {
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
}

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
TOKEN_RE = re.compile(r"[\w\u0900-\u097F]+", re.UNICODE)


def _tokenize(text: str) -> list[str]:
    return [tok.lower() for tok in TOKEN_RE.findall(text)]


def detect_dialect(text: str) -> DialectAnalysis:
    """Analyze text to identify Garhwali, Kumaoni, Hindi, Hinglish, or English."""
    cleaned = text.strip()
    tokens = _tokenize(cleaned)
    has_devanagari = bool(DEVANAGARI_RE.search(cleaned))

    garhwali_hits = [t for t in tokens if t in GARHWALI_MARKERS]
    kumaoni_hits = [t for t in tokens if t in KUMAONI_MARKERS]
    hinglish_hits = [t for t in tokens if t in HINGLISH_MARKERS]

    garhwali_exclusive = [t for t in garhwali_hits if t not in KUMAONI_MARKERS]
    kumaoni_exclusive = [t for t in kumaoni_hits if t not in GARHWALI_MARKERS]

    g_score = len(garhwali_exclusive) * 2.0 + (len(garhwali_hits) - len(garhwali_exclusive)) * 0.7
    k_score = len(kumaoni_exclusive) * 2.0 + (len(kumaoni_hits) - len(kumaoni_exclusive)) * 0.7

    lowered = cleaned.lower()
    if "गढ़वाली" in cleaned or "garhwali" in lowered:
        g_score += 4.0
    if "कुमाऊँनी" in cleaned or "कुमाऊनी" in cleaned or "kumaoni" in lowered:
        k_score += 4.0

    dialect: DialectCode
    confidence: float
    matched: list[str]

    if g_score > k_score and g_score >= 1.5:
        dialect = "garhwali"
        matched = list(dict.fromkeys(garhwali_hits))
        confidence = min(0.95, 0.55 + 0.1 * g_score)
    elif k_score > g_score and k_score >= 1.5:
        dialect = "kumaoni"
        matched = list(dict.fromkeys(kumaoni_hits))
        confidence = min(0.95, 0.55 + 0.1 * k_score)
    elif has_devanagari:
        dialect = "hindi"
        matched = list(dict.fromkeys([t for t in tokens if t in UTTARAKHAND_SHARED]))
        confidence = 0.85
    elif len(hinglish_hits) >= 1:
        dialect = "hinglish"
        matched = list(dict.fromkeys(hinglish_hits + [t for t in tokens if t in UTTARAKHAND_SHARED]))
        confidence = min(0.9, 0.6 + 0.08 * len(matched))
    else:
        dialect = "english"
        matched = []
        confidence = 0.75

    extra_terms = [DIALECT_SEARCH_EXPANSIONS[t] for t in tokens if t in DIALECT_SEARCH_EXPANSIONS]
    normalized_query = f"{cleaned} {' '.join(extra_terms)}".strip()

    labels: dict[DialectCode, str] = {
        "garhwali": "गढ़वाली (Garhwali)",
        "kumaoni": "कुमाऊँनी (Kumaoni)",
        "hindi": "हिन्दी (Hindi)",
        "hinglish": "हिन्दी / बोलचाल (Hinglish)",
        "english": "English",
    }

    return DialectAnalysis(
        dialect=dialect,
        confidence=round(confidence, 2),
        matched_markers=matched,
        normalized_query=normalized_query,
        response_language_label=labels[dialect],
    )


def build_dialect_instruction(dialect: DialectCode) -> str:
    """Return strict, authentic grammar & vocabulary rules for the selected dialect."""
    if dialect == "garhwali":
        return (
            "MANDATORY LANGUAGE: PURE GARHWALI (शुद्ध गढ़वाली) — NEVER STANDARD HINDI OR ENGLISH.\n"
            "Even if the user asks in English or Hindi, you MUST translate your entire answer into natural, idiomatic Garhwali (Devanagari script).\n\n"
            "STRICT HINDI-TO-GARHWALI GRAMMAR CONVERSION (FOLLOW EVERY RULE):\n"
            "- NEVER use Hindi auxiliaries: 'है', 'हैं', 'था', 'थी', 'थे', 'हूँ', 'होता है', 'होती है', 'मिलती है', 'सकते हैं'.\n"
            "- ALWAYS use Garhwali verbs & auxiliaries: 'छ' (singular is), 'छन' (plural are), 'छौं' (am), 'छौ' (was/are), 'हूंद छ' / 'ह्वे जांद छ' (happens), 'मिलदी छ' / 'मिलद छन' (is/are received), 'बणद छन', 'करणु छ' (must do), 'करी सकदा छन' (can do), 'बोलण', 'जाणू', 'समझण'.\n"
            "- Postpositions: 'में' -> 'मा', 'से' -> 'बटि / बटी', 'को / के लिए' -> 'तैं / थैं / कू / खातिर', 'का / की / के' -> 'कु / की / का', 'और' -> 'अर', 'यह / ये' -> 'यो / ई', 'वह' -> 'ऊ / वू'.\n"
            "- Pronouns & Nouns: 'मैं' -> 'मी/मि', 'मेरा' -> 'म्यरो', 'हमारा' -> 'हमरो', 'तुम्हारा/आपका' -> 'तुमरो/तुमरी', 'बेटी' -> 'नौनी/च्येली', 'कहाँ' -> 'कख', 'कैसे' -> 'कनु/कनी', 'कितना' -> 'कतगा/कथगा', 'बहुत अच्छा' -> 'बड़ी भलो', 'पानी' -> 'पाणी', 'पहाड़' -> 'डांडा-कांडा'.\n\n"
            "FEW-SHOT GARHWALI EXAMPLES (NOTICE ZERO HINDI ENDINGS):\n"
            "Example 1:\n"
            "User (English): Tell me about Nanda Gaura scheme.\n"
            "BOLI (Garhwali): नंदा गौरा योजना उत्तराखंड सरकार की बड़ी भली योजना छ। ई योजना मा हमर पहाड़ का स्थायी निवासी परिवारूं की नौनी (बेटी) का जनम पर ₹11,000 अर 12वीं पास करी 18 साल की उमर पूरी होण पर आगे की पढ़ाई कू ₹51,000 की आर्थिक मदद मिलदी छ। तुम नजदीकी आंगनवाड़ी केंद्र या CSC बटि ईकु आवेदन करी सकदा छन।\n\n"
            "Example 2:\n"
            "User (Hindi): पहाड़ों में मडुआ की खेती कैसे होती है?\n"
            "BOLI (Garhwali): हमर डांडा-कांडा मा मडुआ (कोदा) अर झंगोरा खरीफ की मुख्य फसल छन। मई-जून का मैना मा यूंकी बुवाई हूंद छ अर सितंबर-अक्टूबर मा कटाई करी जांदी छ। यूं फसलों तैं कम पाणी की जरूरत पड़दी छ, अर सरकार सहकारी समिति (MPACS) बटि मडुआ की MSP पर खरीद भी करदी छ।"
        )
    if dialect == "kumaoni":
        return (
            "MANDATORY LANGUAGE: PURE KUMAONI (शुद्ध कुमाऊँनी) — NEVER STANDARD HINDI OR ENGLISH.\n"
            "Even if the user asks in English or Hindi, you MUST answer strictly in natural Kumaoni (Devanagari script).\n\n"
            "STRICT KUMAONI GRAMMAR RULES:\n"
            "- NEVER use Hindi endings ('है', 'हैं', 'मिलती है', 'सकते हैं').\n"
            "- ALWAYS use Kumaoni forms: 'छु / छू' (am/is), 'छन' (are), 'छौ', 'हूंछ', 'मिलैं छ', 'मिलनी छन', 'कर सकछा', 'करुलो', 'म्ये' (में), 'बटि / है' (से), 'कैं / कैथें' (को/के लिए), 'मि / म्यर' (मैं/मेरा), 'तुम / तुमर', 'हमार', 'कतु' (कितना), 'कैले' (कैसे), 'कसिक' (कैसा), 'ईजा/बूबू/दाज्यू/भुली', 'भलो'.\n\n"
            "EXAMPLE KUMAONI:\n"
            "User: Tell me about Ghasyari scheme.\n"
            "BOLI: घस्यारी कल्याण योजना म्ये पहाड़ की ईजा-भुली लोगों कैं जंगल बटि घास ल्हाण की तकलीफ है बचाण कैं सस्तो अर पौष्टिक पशु चारा (साइलेज) मिलैं छ। तुमर परिवार नजदीकी सहकारी समिति (MPACS) म्ये जाइबेर यौ योजना कु लाभ ले सकैं छ।"
        )
    if dialect == "hinglish":
        return (
            "The user wrote in Hinglish (Romanized Hindi/pahadi). Reply in clean, simple Hindi "
            "(Devanagari script) so both reading and voice playback sound natural and clear."
        )
    if dialect == "english":
        return (
            "MANDATORY LANGUAGE: ENGLISH.\n"
            "Even if the knowledge context is in Hindi, translate and answer completely in clear, friendly English "
            "(keeping proper Uttarakhand scheme/place names recognizable)."
        )
    return (
        "MANDATORY LANGUAGE: STANDARD HINDI (सरल मानक हिन्दी).\n"
        "Answer in warm, natural, simple Hindi (Devanagari script, using 'है/हैं/सकते हैं')."
    )
