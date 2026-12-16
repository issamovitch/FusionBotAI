/**
 * Widget header menu configuration (Tools → Chatbot Menu).
 *
 * Persisted in `Bot.menuConfig`; also sent to the public chat page so the
 * widget knows which built-in actions and custom items to render.
 */

export const MAX_MENU_ITEMS = 8;

export type BotMenuItemAction = "url" | "flow";

export type BotMenuItem = {
  id: string;
  label: string;
  action: BotMenuItemAction;
  url?: string;
  flowId?: string;
  flowName?: string;
};

export type BotMenuConfig = {
  restart: boolean;
  clear: boolean;
  handoff: boolean;
  items: BotMenuItem[];
};

export const DEFAULT_MENU_CONFIG: BotMenuConfig = {
  restart: false,
  clear: false,
  handoff: false,
  items: [],
};

export const MENU_LABELS = {
  restart: "Restart conversation",
  clear: "Clear messages",
  handoff: "Talk to a human",
} as const;

export type BuiltInMenuAction = keyof typeof MENU_LABELS;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function normalizeMenuConfig(input: unknown): BotMenuConfig {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      raw = null;
    }
  }
  if (!isRecord(raw)) {
    return { ...DEFAULT_MENU_CONFIG, items: [] };
  }

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const seenIds = new Set<string>();
  const items: BotMenuItem[] = [];

  rawItems.slice(0, MAX_MENU_ITEMS).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const label = cleanText(entry.label, 80);
    if (!label) return;

    let id = cleanText(entry.id, 64) || `item-${index + 1}`;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${id.slice(0, 56)}-${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);

    if (entry.action === "flow") {
      const flowId = cleanText(entry.flowId, 64);
      if (!flowId) return;
      const flowName = cleanText(entry.flowName, 120);
      items.push({
        id,
        label,
        action: "flow",
        flowId,
        ...(flowName ? { flowName } : {}),
      });
      return;
    }

    if (entry.action === "url") {
      const url = cleanText(entry.url, 2_000);
      if (!url || !isHttpUrl(url)) return;
      items.push({ id, label, action: "url", url });
    }
  });

  return {
    restart: raw.restart === true,
    clear: raw.clear === true,
    handoff: raw.handoff === true,
    items,
  };
}

export function menuHasEntries(menu: BotMenuConfig): boolean {
  if (menu.restart || menu.clear || menu.handoff) return true;
  return menu.items.some((item) =>
    item.action === "url" ? Boolean(item.url) : Boolean(item.flowId),
  );
}

/** Ordered list of built-in menu actions that are switched on. */
export function enabledBuiltIns(menu: BotMenuConfig): BuiltInMenuAction[] {
  const actions: BuiltInMenuAction[] = [];
  if (menu.restart) actions.push("restart");
  if (menu.clear) actions.push("clear");
  if (menu.handoff) actions.push("handoff");
  return actions;
}
