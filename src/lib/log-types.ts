/** Error/warning categories shown in the Tools → Logs section. */
export const LOG_TYPES = [
  {
    value: "api_request",
    label: "API request",
    description: "A flow's API Request node failed.",
  },
  {
    value: "ai_key",
    label: "AI key",
    description: "The AI provider rejected the key or could not answer.",
  },
  {
    value: "elevenlabs_key",
    label: "ElevenLabs key",
    description: "ElevenLabs rejected the key, had no credit or failed.",
  },
  {
    value: "stripe_key",
    label: "Stripe key",
    description: "Stripe rejected the key or could not create a checkout.",
  },
  {
    value: "free_limit",
    label: "Free AI limit",
    description: "The monthly free AI reply limit was reached.",
  },
  {
    value: "email",
    label: "Email",
    description: "A flow email or notification could not be sent.",
  },
  {
    value: "webhook",
    label: "Webhook",
    description: "A Stripe webhook could not be verified or processed.",
  },
  {
    value: "transcription",
    label: "Transcription",
    description: "A voice message could not be transcribed.",
  },
  {
    value: "knowledge_base",
    label: "Knowledge Base",
    description:
      "A Knowledge Base file could not be processed or a search failed.",
  },
] as const;

export type BotLogType = (typeof LOG_TYPES)[number]["value"];

export const BOT_LOG_TYPES: BotLogType[] = LOG_TYPES.map((entry) => entry.value);

export function isBotLogType(value: unknown): value is BotLogType {
  return (
    typeof value === "string" &&
    LOG_TYPES.some((entry) => entry.value === value)
  );
}

export function logTypeLabel(value: string): string {
  return LOG_TYPES.find((entry) => entry.value === value)?.label ?? value;
}

export type BotLogLevel = "error" | "warning";
