import { NextResponse } from "next/server";

import { db } from "@/lib/db";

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

  const { elevenlabsApiKey, elevenlabsSttEnabled, ...publicBot } = bot;
  return NextResponse.json(
    {
      bot: {
        ...publicBot,
        sttEnabled: Boolean(elevenlabsSttEnabled && elevenlabsApiKey),
        avatarUrl: bot.avatarUrl ? `/api/widget/${publicId}/logo` : null,
      },
    },
    { headers: CORS_HEADERS },
  );
}
