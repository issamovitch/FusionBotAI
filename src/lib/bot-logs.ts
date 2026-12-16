import "server-only";

import { db } from "@/lib/db";
import type { BotLogLevel, BotLogType } from "@/lib/log-types";

/** Logs older than this are deleted automatically. */
export const LOG_RETENTION_DAYS = 30;
const MAX_LOG_MESSAGE_LENGTH = 600;

/**
 * Removes secrets and long credential-looking strings from a log message.
 * Logs are shown to agencies, so tokens must never reach the database.
 */
export function sanitizeLogMessage(raw: unknown): string {
  let text = formatError(raw);

  text = text.replace(/\r\n?/g, "\n");
  // Authorization headers, bearer tokens and common provider key prefixes.
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, "Bearer [redacted]");
  text = text.replace(
    /\b(?:sk|rk|pk|whsec|re|gsk|xai|am|AIza)[_-][A-Za-z0-9._-]{6,}/gi,
    "[redacted]",
  );
  text = text.replace(/\bAIza[0-9A-Za-z_-]{12,}/g, "[redacted]");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[redacted]");
  // Query parameters and JSON fields that commonly carry credentials.
  text = text.replace(
    /([?&](?:key|api[_-]?key|apikey|token|secret|access_token|password|auth)=)[^&\s#]+/gi,
    "$1[redacted]",
  );
  text = text.replace(
    /((?:x-api-key|authorization|api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?)[^"'\s,;]+/gi,
    "$1[redacted]",
  );
  // Long opaque tokens (hex/base64-like) that are unlikely to be prose.
  text = text.replace(/\b[A-Za-z0-9+/=_-]{48,}\b/g, "[redacted]");

  text = text.replace(/[ \t]+/g, " ").trim();
  if (text.length > MAX_LOG_MESSAGE_LENGTH) {
    text = `${text.slice(0, MAX_LOG_MESSAGE_LENGTH - 1)}…`;
  }
  return text || "Unknown error.";
}

function formatError(value: unknown): string {
  if (value instanceof Error) {
    return value.message || value.name || "Unknown error.";
  }
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "Unknown error.";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export type BotLogInput = {
  botId: string;
  type: BotLogType;
  message: unknown;
  level?: BotLogLevel;
  flowId?: string | null;
  flowName?: string | null;
  nodeKey?: string | null;
  nodeLabel?: string | null;
  contactId?: string | null;
};

/**
 * Stores one agency-readable log entry. Never throws: logging must not break
 * the visitor-facing request that failed.
 */
export async function logBotEvent(input: BotLogInput): Promise<void> {
  try {
    await db.botLog.create({
      data: {
        botId: input.botId,
        level: input.level ?? "error",
        type: input.type,
        message: sanitizeLogMessage(input.message),
        flowId: input.flowId ?? null,
        flowName: input.flowName ?? null,
        nodeKey: input.nodeKey ?? null,
        nodeLabel: input.nodeLabel ?? null,
        contactId: input.contactId ?? null,
      },
    });
  } catch (error) {
    console.error(
      "[bot-logs] Could not store log entry:",
      error instanceof Error ? error.message : "unknown error",
    );
  }
}

export function logRetentionCutoff(now = new Date()): Date {
  return new Date(now.getTime() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** Deletes entries older than the 30-day retention window for one bot. */
export async function pruneBotLogs(botId: string): Promise<void> {
  try {
    await db.botLog.deleteMany({
      where: { botId, createdAt: { lt: logRetentionCutoff() } },
    });
  } catch {
    /* pruning is best effort */
  }
}
