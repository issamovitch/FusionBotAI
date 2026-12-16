import "server-only";

const ELEVENLABS_API = "https://api.elevenlabs.io/v1";
const REQUEST_TIMEOUT_MS = 30_000;
const TTS_MODEL_ID = "eleven_multilingual_v2";
const STT_MODEL_ID = "scribe_v1";

export class ElevenLabsError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ElevenLabsError";
    this.status = status;
  }
}

async function errorMessage(response: Response): Promise<string> {
  const data = (await response.json().catch(() => null)) as {
    detail?: unknown;
    message?: unknown;
    error?: unknown;
  } | null;
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (detail && typeof detail === "object") {
    const nested = detail as { message?: unknown };
    if (typeof nested.message === "string" && nested.message.trim()) {
      return nested.message.trim();
    }
  }
  if (typeof data?.message === "string" && data.message.trim()) {
    return data.message.trim();
  }
  if (typeof data?.error === "string" && data.error.trim()) {
    return data.error.trim();
  }
  return `ElevenLabs answered with ${response.status}.`;
}

async function elevenLabsFetch(
  path: string,
  key: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("xi-api-key", key);
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${ELEVENLABS_API}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ElevenLabsError(
      error instanceof Error && error.name === "TimeoutError"
        ? "ElevenLabs timed out."
        : "Could not reach ElevenLabs.",
      502,
    );
  }

  if (!response.ok) {
    throw new ElevenLabsError(await errorMessage(response), response.status);
  }
  return response;
}

export type ElevenLabsVoice = {
  id: string;
  name: string;
  previewUrl: string | null;
  category: string;
};

/** Voices available to this account (premade + account voices), sorted by name. */
export async function listElevenLabsVoices(
  key: string,
): Promise<ElevenLabsVoice[]> {
  const response = await elevenLabsFetch("/voices", key);
  const data = (await response.json().catch(() => null)) as {
    voices?: Array<{
      voice_id?: unknown;
      name?: unknown;
      preview_url?: unknown;
      category?: unknown;
    }>;
  } | null;
  const rows = Array.isArray(data?.voices) ? data.voices : [];
  return rows
    .flatMap((voice) => {
      const id = typeof voice.voice_id === "string" ? voice.voice_id.trim() : "";
      const name = typeof voice.name === "string" ? voice.name.trim() : "";
      if (!id || !name) return [];
      return [
        {
          id,
          name,
          previewUrl:
            typeof voice.preview_url === "string" && voice.preview_url.trim()
              ? voice.preview_url.trim()
              : null,
          category:
            typeof voice.category === "string" ? voice.category.trim() : "",
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** Proves the key can list this account's voices. */
export async function validateElevenLabsKey(key: string): Promise<void> {
  await listElevenLabsVoices(key);
}

/** Generates MP3 speech with one of the account's voices. */
export async function synthesizeSpeech(
  key: string,
  voiceId: string,
  text: string,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const response = await elevenLabsFetch(
    `/text-to-speech/${encodeURIComponent(voiceId)}`,
    key,
    {
      method: "POST",
      headers: { Accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: TTS_MODEL_ID,
      }),
    },
  );
  const buffer = new Uint8Array(await response.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new ElevenLabsError("ElevenLabs returned empty audio.", 502);
  }
  const contentType =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "";
  return {
    bytes: buffer,
    mime: contentType.startsWith("audio/") ? contentType : "audio/mpeg",
  };
}

/** Transcribes an audio upload using ElevenLabs Scribe. */
export async function transcribeSpeech(
  key: string,
  audio: Blob,
  fileName: string,
): Promise<string> {
  const form = new FormData();
  form.append("file", audio, fileName);
  form.append("model_id", STT_MODEL_ID);
  const response = await elevenLabsFetch("/speech-to-text", key, {
    method: "POST",
    body: form,
  });
  const data = (await response.json().catch(() => null)) as {
    text?: unknown;
  } | null;
  return typeof data?.text === "string" ? data.text.trim() : "";
}
