import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { CHATBOT_SELECT, findOwnedBot, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  CUSTOM_CSS_MAX_BYTES,
  customCssBytes,
  normalizeWidgetTheme,
  sanitizeCustomCss,
} from "@/lib/widget-theme";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const IMAGE_DATA_URL =
  /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i;
const MAX_AVATAR_LENGTH = 3_000_000;
const MAX_LAUNCHER_ICON_LENGTH = 1_500_000;

/** Saves the Style tab: identity, widget theme and custom CSS. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Invalid request", 400);
  }
  const record = body as Record<string, unknown>;

  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!name) return jsonError("Chatbot name is required.", 400);
  if (name.length > 80) return jsonError("Chatbot name is too long.", 400);

  const themeInput =
    record.theme && typeof record.theme === "object" && !Array.isArray(record.theme)
      ? (record.theme as Record<string, unknown>)
      : null;
  if (!themeInput) return jsonError("Missing widget theme.", 400);

  const rawCss =
    typeof themeInput.customCss === "string" ? themeInput.customCss : "";
  if (customCssBytes(rawCss) > CUSTOM_CSS_MAX_BYTES) {
    return jsonError("Custom CSS must be 20 KB or smaller.", 400);
  }
  const customCss = sanitizeCustomCss(rawCss);
  const theme = normalizeWidgetTheme({ ...themeInput, customCss });

  // undefined keeps the saved avatar; null removes it; a data URL replaces it.
  let avatarUrl: string | null | undefined;
  if (record.avatarUrl === null || record.avatarUrl === "") {
    avatarUrl = null;
  } else if (
    typeof record.avatarUrl === "string" &&
    record.avatarUrl.startsWith("data:")
  ) {
    if (!IMAGE_DATA_URL.test(record.avatarUrl)) {
      return jsonError(
        "The avatar must be a PNG, JPG, WEBP, GIF or SVG image.",
        400,
      );
    }
    if (record.avatarUrl.length > MAX_AVATAR_LENGTH) {
      return jsonError("The avatar must be smaller than 2 MB.", 400);
    }
    avatarUrl = record.avatarUrl;
  }

  // undefined keeps the saved icon; null/"" removes it; a data URL replaces it.
  let launcherIconUrl: string | null | undefined;
  if (record.launcherIconUrl === null || record.launcherIconUrl === "") {
    launcherIconUrl = null;
  } else if (
    typeof record.launcherIconUrl === "string" &&
    record.launcherIconUrl.startsWith("data:")
  ) {
    if (!IMAGE_DATA_URL.test(record.launcherIconUrl)) {
      return jsonError(
        "The launcher icon must be a PNG, JPG, WEBP, GIF or SVG image.",
        400,
      );
    }
    if (record.launcherIconUrl.length > MAX_LAUNCHER_ICON_LENGTH) {
      return jsonError("The launcher icon must be smaller than 1 MB.", 400);
    }
    launcherIconUrl = record.launcherIconUrl;
  }

  const chatbot = await db.bot.update({
    where: { id: botId },
    data: {
      name,
      ...(avatarUrl !== undefined ? { avatarUrl } : {}),
      color: theme.color,
      themeMode: theme.mode,
      themeFont: theme.font,
      themeSubtitle: theme.subtitle,
      launcherPosition: theme.launcherPosition,
      themeCorners: theme.corners,
      themeSize: theme.size,
      customCss: customCss || null,
      ...(launcherIconUrl !== undefined ? { launcherIconUrl } : {}),
    },
    select: CHATBOT_SELECT,
  });

  return NextResponse.json({ ok: true, chatbot: toChatbotRow(chatbot) });
}
