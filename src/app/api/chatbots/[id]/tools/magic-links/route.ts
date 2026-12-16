import { NextResponse } from "next/server";
import { z } from "zod";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { createMagicLink, toMagicLinkRow } from "@/lib/magic-links";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const createSchema = z.object({
  url: z.string().trim().min(1, "Enter a website URL.").max(2_000, "That URL is too long."),
});

function normalizeTargetUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Lists generated magic links for one chatbot, newest first. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const links = await db.magicLink.findMany({
    where: { botId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      targetUrl: true,
      token: true,
      createdAt: true,
      lastOpenedAt: true,
    },
  });

  return NextResponse.json({ links: links.map(toMagicLinkRow) });
}

/** Creates a signed demo link: target website + this bot's widget on top. */
export async function POST(request: Request, { params }: Params) {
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

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const targetUrl = normalizeTargetUrl(parsed.data.url);
  if (!targetUrl) {
    return jsonError(
      "Enter a full website URL starting with http:// or https://.",
      400,
    );
  }

  const link = await createMagicLink(botId, targetUrl);
  return NextResponse.json({ link }, { status: 201 });
}
