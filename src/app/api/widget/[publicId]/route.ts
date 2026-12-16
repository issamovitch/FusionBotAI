import { NextResponse } from "next/server";

import {
  CHATBOT_INACTIVE_MESSAGE,
  DOMAIN_BLOCKED_MESSAGE,
  isEmbedAllowed,
} from "@/lib/allowed-domains";
import { db } from "@/lib/db";
import { normalizeProactiveGreeting } from "@/lib/proactive-greeting";
import { launcherCustomCss, widgetThemeFromBot } from "@/lib/widget-theme";

export const dynamic = "force-dynamic";

/** Public config for the embedded widget: no secrets, origin-checked. */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
} as const;

type Params = { params: Promise<{ publicId: string }> };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request, { params }: Params) {
  const { publicId } = await params;
  const embedOrigin = new URL(request.url).searchParams.get("embedOrigin");

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: {
      active: true,
      allowedDomains: true,
      name: true,
      avatarUrl: true,
      welcomeMessage: true,
      color: true,
      language: true,
      themeMode: true,
      themeFont: true,
      themeSubtitle: true,
      launcherIconUrl: true,
      launcherPosition: true,
      themeCorners: true,
      themeSize: true,
      customCss: true,
      elevenlabsSttEnabled: true,
      elevenlabsApiKey: true,
      proactiveGreeting: true,
    },
  });

  if (!bot) {
    return NextResponse.json(
      { error: "Chatbot not found" },
      { status: 404, headers: CORS_HEADERS },
    );
  }

  if (!bot.active) {
    return NextResponse.json(
      { error: CHATBOT_INACTIVE_MESSAGE },
      { status: 403, headers: CORS_HEADERS },
    );
  }

  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin,
    })
  ) {
    return NextResponse.json(
      { error: DOMAIN_BLOCKED_MESSAGE },
      { status: 403, headers: CORS_HEADERS },
    );
  }

  const {
    elevenlabsApiKey,
    elevenlabsSttEnabled,
    themeMode,
    themeFont,
    themeSubtitle,
    launcherIconUrl,
    launcherPosition,
    themeCorners,
    themeSize,
    customCss,
    proactiveGreeting,
    ...rest
  } = bot;
  const publicBot = {
    name: rest.name,
    avatarUrl: rest.avatarUrl,
    welcomeMessage: rest.welcomeMessage,
    color: rest.color,
    language: rest.language,
  };
  const theme = widgetThemeFromBot(
    {
      color: bot.color,
      themeMode,
      themeFont,
      themeSubtitle,
      launcherIconUrl,
      launcherPosition,
      themeCorners,
      themeSize,
    },
    publicId,
  );

  const originQuery =
    typeof embedOrigin === "string" && embedOrigin.trim()
      ? `?embedOrigin=${encodeURIComponent(embedOrigin.trim())}`
      : "";

  return NextResponse.json(
    {
      bot: {
        ...publicBot,
        sttEnabled: Boolean(elevenlabsSttEnabled && elevenlabsApiKey),
        avatarUrl: bot.avatarUrl
          ? `/api/widget/${publicId}/logo${originQuery}`
          : null,
        greeting: normalizeProactiveGreeting(proactiveGreeting),
        theme: {
          ...theme,
          launcherIconUrl: theme.launcherIconUrl
            ? `${theme.launcherIconUrl}${originQuery}`
            : null,
          customCss: "",
          launcherCss: launcherCustomCss(customCss),
        },
      },
    },
    { headers: CORS_HEADERS },
  );
}
