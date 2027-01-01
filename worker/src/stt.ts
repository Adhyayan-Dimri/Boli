const WHISPER_UTTARAKHAND_PROMPT =
  "गढ़वाली, कुमाऊँनी, हिन्दी, उत्तराखंड, पैलाग, भलो छ, कख, कतु, " +
  "मडुआ, झंगोरा, घस्यारी, नंदा गौरा, चार धाम, बद्रीनाथ, केदारनाथ, नौला।";

export async function transcribeAudio(
  audioFile: File,
  env: Env
): Promise<{ text: string; provider: string }> {
  if (!env.GROQ_API_KEY) {
    return {
      text: "पैलाग, उत्तराखंड की सरकारी योजनाओं के बारे में बताइए।",
      provider: "mock",
    };
  }

  const formData = new FormData();
  formData.append("file", audioFile, audioFile.name || "voice.webm");
  formData.append("model", env.GROQ_STT_MODEL || "whisper-large-v3-turbo");
  formData.append("language", "hi");
  formData.append("prompt", WHISPER_UTTARAKHAND_PROMPT);
  formData.append("response_format", "json");

  const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
    },
    body: formData,
  });

  if (!resp.ok) {
    throw new Error(`Groq STT HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as { text?: string };
  return {
    text: (data.text ?? "").trim(),
    provider: "groq",
  };
}
