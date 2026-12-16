import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { widgetThemeFromBot } from "@/lib/widget-theme";

export const dynamic = "force-dynamic";

/** Public config for the embedded widget: no secrets, any origin allowed. */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "public, max-age=30",
} as const;

type Params = { params: Promise<{ publicId: string }> };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(_request: Request, { params }: Params) {
  const { publicId } = await params;

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: {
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
      elevenlabsSttEnabled: true,
      elevenlabsApiKey: true,
    },
  });

  if (!bot) {
    return NextResponse.json(
      { error: "Chatbot not found" },
      { status: 404, headers: CORS_HEADERS },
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
    ...publicBot
  } = bot;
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

  return NextResponse.json(
    {
      bot: {
        ...publicBot,
        sttEnabled: Boolean(elevenlabsSttEnabled && elevenlabsApiKey),
        avatarUrl: bot.avatarUrl ? `/api/widget/${publicId}/logo` : null,
        theme: { ...theme, customCss: "" },
      },
    },
    { headers: CORS_HEADERS },
  );
}
