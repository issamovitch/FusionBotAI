import { GoogleGenAI } from "@google/genai";

import "server-only";

export const CHAT_MODEL = "gemini-3-flash-preview";

let client: GoogleGenAI | null = null;

/** Lazily creates the SDK client so the API key is only read at runtime. */
function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      // gemini-3-flash-preview is served from the v1beta endpoint.
      httpOptions: { apiVersion: "v1beta" },
    });
  }
  return client;
}

export type HistoryMessage = {
  role: "user" | "assistant" | "admin";
  content: string;
  parts: unknown;
};

export type ChatReply = {
  text: string;
  parts: unknown[];
  tokensIn: number;
  tokensOut: number;
};

type GenAiPart = { text?: string; thought?: boolean; [key: string]: unknown };

function toContents(history: HistoryMessage[]) {
  return history.map((message) => {
    const stored = Array.isArray(message.parts) ? message.parts : null;
    const parts: GenAiPart[] =
      stored && stored.length > 0
        ? // Keep parts intact (thoughtSignature included).
          (stored as GenAiPart[])
        : [{ text: message.content }];

    return {
      role: message.role === "user" ? "user" : "model",
      parts,
    };
  });
}

export async function generateChatReply({
  systemInstruction,
  history,
}: {
  systemInstruction: string;
  history: HistoryMessage[];
}): Promise<ChatReply> {
  const ai = getClient();

  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: toContents(history),
    config: {
      systemInstruction: systemInstruction || undefined,
      temperature: 0.4,
    },
  });

  const parts = (response.candidates?.[0]?.content?.parts ?? []) as GenAiPart[];
  const text =
    response.text ??
    parts
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();

  const usage = response.usageMetadata;

  return {
    text,
    parts,
    tokensIn: usage?.promptTokenCount ?? 0,
    tokensOut: usage?.candidatesTokenCount ?? 0,
  };
}
