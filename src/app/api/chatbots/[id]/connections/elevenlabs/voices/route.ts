import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  ElevenLabsError,
  listElevenLabsVoices,
} from "@/lib/elevenlabs";
import { decryptSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Voices available to the bot's own ElevenLabs account, sorted by name. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const row = await db.bot.findUnique({
    where: { id: botId },
    select: { elevenlabsApiKey: true },
  });
  if (!row?.elevenlabsApiKey) {
    return jsonError("Connect ElevenLabs in the Connections tab first.", 400);
  }

  let key: string;
  try {
    key = decryptSecret(row.elevenlabsApiKey);
  } catch {
    return jsonError(
      "The saved ElevenLabs key cannot be decrypted. Save it again.",
      400,
    );
  }

  try {
    return NextResponse.json({ voices: await listElevenLabsVoices(key) });
  } catch (error) {
    if (error instanceof ElevenLabsError) {
      return jsonError(error.message, error.status < 500 ? 400 : 502);
    }
    return jsonError("Could not load ElevenLabs voices.", 502);
  }
}
