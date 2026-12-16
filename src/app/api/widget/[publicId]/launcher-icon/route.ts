import { NextResponse } from "next/server";

import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "public, max-age=0, must-revalidate",
} as const;

type Params = { params: Promise<{ publicId: string }> };

/** Serves the uploaded launcher icon so its data URL stays out of page HTML. */
export async function GET(_request: Request, { params }: Params) {
  const { publicId } = await params;

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: { launcherIconUrl: true },
  });

  const value = bot?.launcherIconUrl ?? "";
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(value);
  if (!match) {
    return new NextResponse(null, { status: 404, headers: CORS_HEADERS });
  }

  const bytes = Buffer.from(match[2], "base64");

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": match[1],
      "Content-Length": String(bytes.byteLength),
    },
  });
}
