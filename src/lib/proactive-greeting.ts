/**
 * Proactive greeting bubble shown above the embed launcher after a delay.
 * Stored on `Bot.proactiveGreeting`; evaluated in the browser by widget.js.
 */

export const DEFAULT_GREETING_DELAY_SECONDS = 8;
export const MAX_GREETING_DELAY_SECONDS = 300;
const MAX_GREETING_MESSAGE = 500;
const MAX_URL_RULES = 20;
const MAX_URL_VALUE = 500;

export type ProactiveUrlRuleMatch = "contains" | "equals";

export type ProactiveUrlRule = {
  id: string;
  match: ProactiveUrlRuleMatch;
  value: string;
};

export type ProactiveGreetingConfig = {
  enabled: boolean;
  message: string;
  delaySeconds: number;
  /** When empty, the greeting shows on every page. */
  urlRules: ProactiveUrlRule[];
};

export const DEFAULT_PROACTIVE_GREETING: ProactiveGreetingConfig = {
  enabled: false,
  message: "",
  delaySeconds: DEFAULT_GREETING_DELAY_SECONDS,
  urlRules: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeProactiveGreeting(
  input: unknown,
): ProactiveGreetingConfig {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      raw = null;
    }
  }
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_PROACTIVE_GREETING,
      urlRules: [],
    };
  }

  const rawDelay = Number(raw.delaySeconds);
  const delaySeconds =
    Number.isFinite(rawDelay) && rawDelay >= 1
      ? Math.min(MAX_GREETING_DELAY_SECONDS, Math.round(rawDelay))
      : DEFAULT_GREETING_DELAY_SECONDS;

  const message =
    typeof raw.message === "string"
      ? raw.message.trim().slice(0, MAX_GREETING_MESSAGE)
      : "";

  const seenIds = new Set<string>();
  const urlRules: ProactiveUrlRule[] = [];
  if (Array.isArray(raw.urlRules)) {
    raw.urlRules.slice(0, MAX_URL_RULES).forEach((entry, index) => {
      if (!isRecord(entry)) return;
      const value =
        typeof entry.value === "string"
          ? entry.value.trim().slice(0, MAX_URL_VALUE)
          : "";
      if (!value) return;
      let id =
        typeof entry.id === "string" && entry.id.trim()
          ? entry.id.trim().slice(0, 64)
          : `rule-${index + 1}`;
      let suffix = 2;
      while (seenIds.has(id)) {
        id = `${id.slice(0, 56)}-${suffix}`;
        suffix += 1;
      }
      seenIds.add(id);
      urlRules.push({
        id,
        match: entry.match === "equals" ? "equals" : "contains",
        value,
      });
    });
  }

  return {
    enabled: raw.enabled === true,
    message,
    delaySeconds,
    urlRules,
  };
}
