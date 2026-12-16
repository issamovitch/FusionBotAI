import "server-only";

import { logBotEvent } from "@/lib/bot-logs";
import { synthesizeSpeech } from "@/lib/elevenlabs";
import type { MessagePayload } from "@/lib/flows/message-payload";
import { voicePayload } from "@/lib/flows/message-payload";
import { saveGeneratedAudio } from "@/lib/flows/uploads";
import { decryptSecret } from "@/lib/secrets";

export type VoiceReplyBot = {
  id: string;
  elevenlabsApiKey: string | null;
  elevenlabsVoiceId: string | null;
  elevenlabsTtsEnabled: boolean;
};

/**
 * Converts a normal AI text reply into a voice payload (text + saved MP3).
 * Returns the original payload when TTS is off/disallowed or when generation
 * fails, so the text reply is still delivered.
 */
export async function buildVoiceReplyPayload({
  bot,
  text,
  fallbackPayload,
  logPrefix = "elevenlabs",
  contactId,
}: {
  bot: VoiceReplyBot;
  text: string;
  fallbackPayload: MessagePayload;
  logPrefix?: string;
  contactId?: string | null;
}): Promise<MessagePayload> {
  if (
    !bot.elevenlabsTtsEnabled ||
    !bot.elevenlabsApiKey ||
    !bot.elevenlabsVoiceId ||
    fallbackPayload.kind !== "text" ||
    !text.trim()
  ) {
    return fallbackPayload;
  }

  let key: string;
  try {
    key = decryptSecret(bot.elevenlabsApiKey);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(
      `[${logPrefix}] Could not decrypt ElevenLabs key for TTS:`,
      message,
    );
    await logBotEvent({
      botId: bot.id,
      type: "elevenlabs_key",
      message: `Could not read the saved ElevenLabs key: ${message}`,
      contactId: contactId ?? null,
    });
    return fallbackPayload;
  }

  try {
    const audio = await synthesizeSpeech(key, bot.elevenlabsVoiceId, text);
    const saved = await saveGeneratedAudio(bot.id, audio.bytes, audio.mime);
    return voicePayload(text, saved.url);
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 300) : "unknown error";
    console.error(`[${logPrefix}] TTS failed:`, message);
    await logBotEvent({
      botId: bot.id,
      type: "elevenlabs_key",
      message: `Voice reply failed: ${message}`,
      contactId: contactId ?? null,
    });
    return fallbackPayload;
  }
}
