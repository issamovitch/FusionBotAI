/**
 * Centrifugo wiring shared by the server helpers and the browser hook.
 *
 * Channel names deliberately avoid the `:` namespace separator: namespaces
 * must be declared in the Centrifugo config, and we want this to work against
 * a stock server without any extra setup.
 */

export const CONVERSATION_CHANNEL_PREFIX = "conv_";
export const BOT_CHANNEL_PREFIX = "bot_";

/** Everything published for one visitor conversation. */
export function conversationChannel(contactId: string): string {
  return `${CONVERSATION_CHANNEL_PREFIX}${contactId}`;
}

/** Contact-list updates for one chatbot (dashboard only). */
export function botChannel(botId: string): string {
  return `${BOT_CHANNEL_PREFIX}${botId}`;
}

export type RealtimeSettings = {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  tokenSecret: string;
  publicUrl: string;
};

/** Reads the Centrifugo environment once per call. */
export function realtimeSettings(): RealtimeSettings {
  const apiUrl = process.env.CENTRIFUGO_API_URL?.trim() ?? "";
  const apiKey = process.env.CENTRIFUGO_API_KEY?.trim() ?? "";
  const tokenSecret = process.env.CENTRIFUGO_TOKEN_SECRET?.trim() ?? "";
  const publicUrl = process.env.NEXT_PUBLIC_CENTRIFUGO_URL?.trim() ?? "";

  return {
    enabled: Boolean(apiUrl && apiKey && tokenSecret && publicUrl),
    apiUrl: apiUrl.replace(/\/+$/, ""),
    apiKey,
    tokenSecret,
    publicUrl,
  };
}

/**
 * Centrifugo's HTTP API lives under `/api` (or `/api/batch`). Accept an env
 * value with or without that suffix so operators can paste either the server
 * root or the full API URL.
 */
export function realtimeApiEndpoint(
  apiUrl: string,
  batch: boolean,
): string {
  const base = apiUrl.replace(/\/+$/, "");
  if (base.endsWith("/api")) return batch ? `${base}/batch` : base;
  return batch ? `${base}/api/batch` : `${base}/api`;
}
