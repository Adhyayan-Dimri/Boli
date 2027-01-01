/**
 * Zero-key Text-to-Speech synthesis for Cloudflare Workers.
 * Uses Google Translate's public TTS endpoint (matching gTTS) chunked cleanly into MP3 frames
 * and encoded as a playable data URI so no external storage bucket is needed.
 */

const MARKDOWN_CLEAN_RE = /[*_`#>]+/g;

export function cleanTextForSpeech(text: string): string {
  return text
    .replace(MARKDOWN_CLEAN_RE, "")
    .replace(/•/g, ", ")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 750);
}

function splitSpeechChunks(text: string, maxLen = 175): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.split(/(?<=[।.!?])\s+/);
  const chunks: string[] = [];
  let current = "";

  for (const s of sentences) {
    if (!s) continue;
    if ((current + " " + s).trim().length <= maxLen) {
      current = (current + " " + s).trim();
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        current = "";
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function synthesizeSpeechDataUrl(
  text: string,
  lang = "hi"
): Promise<{ audioUrl: string; mimeType: string; provider: string } | null> {
  const spoken = cleanTextForSpeech(text);
  if (!spoken) return null;

  const chunks = splitSpeechChunks(spoken);
  const buffers: Uint8Array[] = [];
  let totalLen = 0;

  for (const chunk of chunks) {
    const ttsUrl = new URL("https://translate.googleapis.com/translate_tts");
    ttsUrl.searchParams.set("ie", "UTF-8");
    ttsUrl.searchParams.set("client", "gtx");
    ttsUrl.searchParams.set("tl", lang);
    ttsUrl.searchParams.set("q", chunk);

    const resp = await fetch(ttsUrl.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Referer": "https://translate.google.com/",
      },
    });
    if (!resp.ok) {
      throw new Error(`TTS upstream HTTP ${resp.status}`);
    }
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.length > 0) {
      buffers.push(buf);
      totalLen += buf.length;
    }
  }

  if (totalLen === 0) return null;

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const buf of buffers) {
    combined.set(buf, offset);
    offset += buf.length;
  }

  return {
    audioUrl: `data:audio/mpeg;base64,${uint8ToBase64(combined)}`,
    mimeType: "audio/mpeg",
    provider: "gtts-edge",
  };
}
