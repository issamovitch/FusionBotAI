/**
 * Widget appearance (Style tab).
 *
 * The widget renders inside its own iframe, so the theme is applied as a single
 * `<style>` block: CSS variables first, then the `fb-` part classes, then the
 * bot's custom CSS last so it can override everything. Keep the `fb-` class
 * names stable — they are documented and users target them in custom CSS.
 */

import {
  fontFaceCss,
  fontStack,
  isWidgetFont,
  type WidgetFont,
} from "@/lib/widget-fonts";

export type { WidgetFont };

export type WidgetMode = "light" | "dark";
export type LauncherPosition = "right" | "left";
export type WidgetCorners = "rounded" | "square";
export type WidgetSize = "compact" | "normal" | "large";

export type WidgetTheme = {
  color: string;
  mode: WidgetMode;
  font: WidgetFont;
  subtitle: string;
  launcherPosition: LauncherPosition;
  corners: WidgetCorners;
  size: WidgetSize;
  /** Data URL or public `/api/widget/.../launcher-icon` URL. */
  launcherIconUrl: string | null;
  customCss: string;
};

export const CUSTOM_CSS_MAX_BYTES = 20 * 1024;

export const DEFAULT_WIDGET_THEME: WidgetTheme = {
  color: "#6366f1",
  mode: "light",
  font: "system",
  subtitle: "Online",
  launcherPosition: "right",
  corners: "rounded",
  size: "normal",
  launcherIconUrl: null,
  customCss: "",
};

export const WIDGET_MODE_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const satisfies ReadonlyArray<{ value: WidgetMode; label: string }>;

export const WIDGET_CORNER_OPTIONS = [
  { value: "rounded", label: "Rounded" },
  { value: "square", label: "Square" },
] as const satisfies ReadonlyArray<{ value: WidgetCorners; label: string }>;

export const WIDGET_SIZE_OPTIONS = [
  { value: "compact", label: "Compact", width: 340, height: 520 },
  { value: "normal", label: "Normal", width: 400, height: 620 },
  { value: "large", label: "Large", width: 460, height: 720 },
] as const satisfies ReadonlyArray<{
  value: WidgetSize;
  label: string;
  width: number;
  height: number;
}>;

export const LAUNCHER_POSITION_OPTIONS = [
  { value: "right", label: "Bottom right" },
  { value: "left", label: "Bottom left" },
] as const satisfies ReadonlyArray<{
  value: LauncherPosition;
  label: string;
}>;

/** Documented, stable class names for custom CSS. Never rename these. */
export const WIDGET_CLASS_NAMES = [
  { name: "fb-container", description: "The whole widget" },
  { name: "fb-header", description: "Top header bar" },
  { name: "fb-avatar", description: "Bot avatar in the header" },
  { name: "fb-title", description: "Bot name in the header" },
  { name: "fb-subtitle", description: "Header subtitle / status line" },
  { name: "fb-body", description: "Scrollable message area" },
  { name: "fb-bubble-bot", description: "Bot message bubble" },
  { name: "fb-bubble-visitor", description: "Visitor message bubble" },
  { name: "fb-bubble-text", description: "Text inside a message bubble" },
  { name: "fb-button", description: "Message button" },
  { name: "fb-file", description: "File download message" },
  { name: "fb-quick-reply", description: "Quick reply chip" },
  { name: "fb-card", description: "Card message" },
  { name: "fb-carousel", description: "Carousel of cards" },
  { name: "fb-audio", description: "Audio player" },
  { name: "fb-input", description: "Message input" },
  { name: "fb-send", description: "Send button" },
  { name: "fb-record", description: "Voice record button" },
  { name: "fb-launcher", description: "Floating launcher button (embed shell)" },
  {
    name: "fb-greeting",
    description: "Proactive greeting bubble above the launcher (embed shell)",
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isWidgetMode(value: unknown): value is WidgetMode {
  return value === "light" || value === "dark";
}

export function isLauncherPosition(value: unknown): value is LauncherPosition {
  return value === "right" || value === "left";
}

export function isWidgetCorners(value: unknown): value is WidgetCorners {
  return value === "rounded" || value === "square";
}

export function isWidgetSize(value: unknown): value is WidgetSize {
  return value === "compact" || value === "normal" || value === "large";
}

export function customCssBytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Drops anything that is not CSS and enforces the size limit. */
export function sanitizeCustomCss(input: unknown): string {
  if (typeof input !== "string") return "";
  let css = input;

  // Remove external imports and charset rules entirely.
  css = css.replace(/@import[\s\S]*?;/gi, "");
  css = css.replace(/@charset[\s\S]*?;/gi, "");

  // Never allow the style element to be closed or HTML to be injected.
  css = css.replace(/<\/?style[^>]*>/gi, "");
  css = css.replace(/<\/?script[^>]*>/gi, "");
  css = css.replace(/<[^>]*>/g, "");
  css = css.replace(/<!--|-->/g, "");

  // Script-ish CSS values.
  css = css.replace(/javascript\s*:/gi, "");
  css = css.replace(/vbscript\s*:/gi, "");
  css = css.replace(/expression\s*\(/gi, "");
  css = css.replace(/-moz-binding\s*:/gi, "");
  css = css.replace(/behavior\s*:/gi, "");

  // Cap by UTF-8 bytes without splitting a multi-byte character.
  if (customCssBytes(css) > CUSTOM_CSS_MAX_BYTES) {
    let low = 0;
    let high = css.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (customCssBytes(css.slice(0, mid)) <= CUSTOM_CSS_MAX_BYTES) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    css = css.slice(0, low);
  }

  return css;
}

function splitSelectorList(value: string): string[] {
  const selectors: string[] = [];
  let current = "";
  let depth = 0;
  let quote = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      current += char;
      if (char === "\\" && index + 1 < value.length) {
        index += 1;
        current += value[index];
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);

    if (char === "," && depth === 0) {
      if (current.trim()) selectors.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) selectors.push(current.trim());
  return selectors;
}

function findBlockEnd(css: string, openIndex: number): number {
  let depth = 0;
  let quote = "";
  for (let index = openIndex; index < css.length; index += 1) {
    const char = css[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return css.length;
}

const LAUNCHER_SELECTOR = /\.(?:fb-launcher|fb-greeting)(?![\w-])/;
const GROUPING_AT_RULES = new Set([
  "media",
  "supports",
  "layer",
  "container",
  "scope",
  "document",
]);

function scopeLauncherRules(css: string): string {
  const output: string[] = [];
  let index = 0;

  while (index < css.length) {
    while (index < css.length && /\s/.test(css[index])) index += 1;
    if (index >= css.length) break;

    const preludeStart = index;
    let quote = "";
    let roundDepth = 0;
    while (index < css.length) {
      const char = css[index];
      if (quote) {
        if (char === "\\") index += 1;
        else if (char === quote) quote = "";
        index += 1;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        index += 1;
        continue;
      }
      if (char === "(") roundDepth += 1;
      else if (char === ")") roundDepth = Math.max(0, roundDepth - 1);
      if ((char === "{" && roundDepth === 0) || (char === ";" && roundDepth === 0)) {
        break;
      }
      index += 1;
    }

    if (index >= css.length) break;
    const prelude = css.slice(preludeStart, index).trim();
    if (css[index] === ";") {
      index += 1;
      continue;
    }

    const blockEnd = findBlockEnd(css, index);
    const body = css.slice(index + 1, blockEnd);
    index = blockEnd + 1;
    if (!prelude) continue;

    if (prelude.startsWith("@")) {
      const atName = /^@([A-Za-z-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
      if (!GROUPING_AT_RULES.has(atName)) continue;
      const inner = scopeLauncherRules(body);
      if (inner) output.push(`${prelude}{${inner}}`);
      continue;
    }

    const selectors = splitSelectorList(prelude)
      .filter((selector) => LAUNCHER_SELECTOR.test(selector))
      .map((selector) =>
        selector.startsWith("#fb-widget")
          ? selector
          : `#fb-widget ${selector}`,
      );
    if (selectors.length === 0) continue;
    const declarations = body.trim();
    if (!declarations) continue;
    output.push(`${selectors.join(",")}{${declarations}}`);
  }

  return output.join("\n");
}

/**
 * Only the `.fb-launcher` and `.fb-greeting` rules from custom CSS, rewritten
 * under `#fb-widget` so they can safely style the embed shell on the host page
 * without touching anything else on the client's site.
 */
export function launcherCustomCss(input: unknown): string {
  const css = sanitizeCustomCss(input).replace(/\/\*[\s\S]*?\*\//g, "");
  if (!css.trim()) return "";
  return sanitizeCustomCss(scopeLauncherRules(css));
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  return typeof value === "string" && HEX_COLOR.test(value.trim())
    ? value.trim().toLowerCase()
    : fallback;
}

export function normalizeWidgetTheme(input: unknown): WidgetTheme {
  const value = isRecord(input) ? input : {};
  const subtitle =
    typeof value.subtitle === "string" ? value.subtitle.trim().slice(0, 80) : "";
  const launcherIconUrl =
    typeof value.launcherIconUrl === "string" && value.launcherIconUrl.trim()
      ? value.launcherIconUrl.trim()
      : null;

  return {
    color: normalizeHexColor(value.color, DEFAULT_WIDGET_THEME.color),
    mode: isWidgetMode(value.mode) ? value.mode : DEFAULT_WIDGET_THEME.mode,
    font: isWidgetFont(value.font) ? value.font : DEFAULT_WIDGET_THEME.font,
    subtitle: subtitle || DEFAULT_WIDGET_THEME.subtitle,
    launcherPosition: isLauncherPosition(value.launcherPosition)
      ? value.launcherPosition
      : DEFAULT_WIDGET_THEME.launcherPosition,
    corners: isWidgetCorners(value.corners)
      ? value.corners
      : DEFAULT_WIDGET_THEME.corners,
    size: isWidgetSize(value.size) ? value.size : DEFAULT_WIDGET_THEME.size,
    launcherIconUrl,
    customCss: sanitizeCustomCss(value.customCss),
  };
}

type BotThemeFields = {
  color?: string | null;
  themeMode?: string | null;
  themeFont?: string | null;
  themeSubtitle?: string | null;
  launcherPosition?: string | null;
  themeCorners?: string | null;
  themeSize?: string | null;
  launcherIconUrl?: string | null;
  customCss?: string | null;
};

/** Maps a Bot row onto a theme, resolving the launcher icon to its public URL. */
export function widgetThemeFromBot(
  bot: BotThemeFields,
  publicId?: string,
): WidgetTheme {
  return normalizeWidgetTheme({
    color: bot.color,
    mode: bot.themeMode,
    font: bot.themeFont,
    subtitle: bot.themeSubtitle,
    launcherPosition: bot.launcherPosition,
    corners: bot.themeCorners,
    size: bot.themeSize,
    launcherIconUrl:
      bot.launcherIconUrl && publicId
        ? `/api/widget/${publicId}/launcher-icon`
        : bot.launcherIconUrl,
    customCss: bot.customCss,
  });
}

function channelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

/** Readable text color on top of the brand color. */
export function contrastText(hex: string): string {
  return luminance(normalizeHexColor(hex, DEFAULT_WIDGET_THEME.color)) > 0.55
    ? "#111827"
    : "#ffffff";
}

/**
 * One style block for the widget iframe: variables, part classes, then the
 * bot's custom CSS last (so equal-specificity rules win).
 */
export function widgetThemeCss(input: WidgetTheme): string {
  const theme = normalizeWidgetTheme(input);
  const light = theme.mode === "light";
  const accentText = contrastText(theme.color);
  const rounded = theme.corners === "rounded";
  const fontSize =
    theme.size === "compact" ? "13px" : theme.size === "large" ? "15px" : "14px";

  const vars: Record<string, string> = {
    "--fb-accent": theme.color,
    "--fb-accent-text": accentText,
    "--fb-font": fontStack(theme.font),
    "--fb-font-size": fontSize,
    "--fb-body-bg": light ? "#fafafa" : "#18181b",
    "--fb-panel-bg": light ? "#ffffff" : "#18181b",
    "--fb-text": light ? "#18181b" : "#f4f4f5",
    "--fb-muted": light ? "#71717a" : "#a1a1aa",
    "--fb-border": light ? "#e4e4e7" : "#3f3f46",
    "--fb-bot-bg": light ? "#ffffff" : "#27272a",
    "--fb-bot-text": light ? "#27272a" : "#f4f4f5",
    "--fb-visitor-text": accentText,
    "--fb-input-bg": light ? "#ffffff" : "#27272a",
    "--fb-input-text": light ? "#18181b" : "#f4f4f5",
    "--fb-placeholder": light ? "#a1a1aa" : "#71717a",
    "--fb-button-bg": light ? "#ffffff" : "#3f3f46",
    "--fb-button-text": light ? "#3f3f46" : "#f4f4f5",
    "--fb-card-bg": light ? "#ffffff" : "#27272a",
    "--fb-notice-bg": light ? "#fffbeb" : "#3f2d0b",
    "--fb-notice-text": light ? "#92400e" : "#fcd34d",
    "--fb-notice-border": light ? "#fde68a" : "#78530c",
    "--fb-bubble-radius": rounded ? "16px" : "0px",
    "--fb-tail-radius": rounded ? "6px" : "0px",
    "--fb-radius-sm": rounded ? "10px" : "0px",
    "--fb-radius-md": rounded ? "12px" : "0px",
    "--fb-radius-lg": rounded ? "18px" : "0px",
    "--fb-avatar-radius": rounded ? "999px" : "0px",
  };

  const varBlock = Object.entries(vars)
    .map(([name, value]) => `${name}:${value};`)
    .join("");
  // Only the selected font's files are referenced by the widget stylesheet.
  const faces = fontFaceCss(theme.font);

  return [
    faces,
    `.fb-container{${varBlock}display:flex;flex-direction:column;width:100%;height:100%;overflow:hidden;background:var(--fb-body-bg);color:var(--fb-text);font-family:var(--fb-font);font-size:var(--fb-font-size);}`,
    `.fb-header{background:var(--fb-accent);color:var(--fb-accent-text);}`,
    `.fb-header button{color:var(--fb-accent-text);}`,
    `.fb-avatar{background:color-mix(in srgb, var(--fb-accent-text) 18%, transparent);border-radius:var(--fb-avatar-radius);}`,
    `.fb-title{color:var(--fb-accent-text);}`,
    `.fb-subtitle{color:color-mix(in srgb, var(--fb-accent-text) 82%, transparent);}`,
    `.fb-status{background:#34d399;}`,
    `.fb-status.fb-status-away{background:#a1a1aa;}`,
    `.fb-body{background:var(--fb-body-bg);}`,
    `.fb-bubble-bot{background:var(--fb-bot-bg);color:var(--fb-bot-text);border:1px solid var(--fb-border);border-radius:var(--fb-bubble-radius);border-bottom-left-radius:var(--fb-tail-radius);}`,
    `.fb-bubble-visitor{background:var(--fb-accent);color:var(--fb-visitor-text);border-radius:var(--fb-bubble-radius);border-bottom-right-radius:var(--fb-tail-radius);}`,
    `.fb-bubble-text{color:inherit;}`,
    `.fb-typing{background:var(--fb-bot-bg);border-color:var(--fb-border);border-radius:var(--fb-bubble-radius);border-bottom-left-radius:var(--fb-tail-radius);}`,
    `.fb-typing-dot{background:var(--fb-muted);}`,
    `.fb-button{background:var(--fb-button-bg);color:var(--fb-button-text);border-color:var(--fb-border);border-radius:var(--fb-radius-sm);}`,
    `.fb-file{background:var(--fb-card-bg);color:var(--fb-text);border-color:var(--fb-border);border-radius:var(--fb-radius-sm);}`,
    `.fb-quick-reply{background:var(--fb-button-bg);color:var(--fb-accent);border-color:var(--fb-accent);border-radius:999px;}`,
    `.fb-card{background:var(--fb-card-bg);border-color:var(--fb-border);border-radius:var(--fb-radius-md);color:var(--fb-text);}`,
    `.fb-card-title{color:var(--fb-text);}`,
    `.fb-card-text{color:var(--fb-muted);}`,
    `.fb-caption{color:var(--fb-muted);}`,
    `.fb-list{background:var(--fb-card-bg);border-color:var(--fb-border);border-radius:var(--fb-radius-md);color:var(--fb-text);}`,
    `.fb-audio{width:100%;background:var(--fb-card-bg);color:var(--fb-text);border-color:var(--fb-border);border-radius:var(--fb-radius-sm);}`,
    `.fb-audio button{background:var(--fb-accent);color:var(--fb-accent-text);}`,
    `.fb-audio input{accent-color:var(--fb-accent);}`,
    `.fb-input{background:var(--fb-input-bg);color:var(--fb-input-text);border-color:var(--fb-border);border-radius:var(--fb-radius-sm);}`,
    `.fb-input::placeholder{color:var(--fb-placeholder);}`,
    `.fb-send{background:var(--fb-accent);color:var(--fb-accent-text);border-radius:var(--fb-radius-sm);}`,
    `.fb-record{background:var(--fb-input-bg);color:var(--fb-muted);border-color:var(--fb-border);border-radius:var(--fb-radius-sm);}`,
    `.fb-record.fb-recording{background:#fef2f2;color:#dc2626;border-color:#fecaca;}`,
    `.fb-menu{background:var(--fb-panel-bg);border-color:var(--fb-border);color:var(--fb-text);}`,
    `.fb-menu .fb-menu-item{color:var(--fb-text);}`,
    `.fb-menu .fb-menu-item:hover{background:color-mix(in srgb, var(--fb-text) 8%, transparent);}`,
    `.fb-menu-danger{color:#dc2626;}`,
    `.fb-notice{background:var(--fb-notice-bg);color:var(--fb-notice-text);border-color:var(--fb-notice-border);}`,
    `.fb-recording-bar{background:#fef2f2;color:#b91c1c;border-color:#fecaca;}`,
    `.fb-composer{background:var(--fb-panel-bg);border-color:var(--fb-border);}`,
    theme.customCss ? `/* Custom CSS */\n${theme.customCss}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
