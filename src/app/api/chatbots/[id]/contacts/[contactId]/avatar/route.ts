import { NextResponse } from "next/server";

import { apiUser } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; contactId: string }> };

/** Serves a contact photo; the stored value is a data URL. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return new NextResponse(null, { status: 404 });

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId },
    select: { avatarUrl: true },
  });

  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(
    contact?.avatarUrl ?? "",
  );
  if (!match) return new NextResponse(null, { status: 404 });

  const bytes = Buffer.from(match[2], "base64");

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": match[1],
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=60",
    },
  });
}
