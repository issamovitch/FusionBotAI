import { after, NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { crawlBot } from "@/lib/bots/crawl-bot";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Starts a fresh crawl for one bot, scoped to the signed-in agency.
 * Only one crawl per bot can run: the status change is an atomic claim.
 */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const bot = await db.bot.findFirst({
    where: { id, agencyId: auth.user.id },
    select: { id: true, sourceUrl: true, status: true },
  });
  if (!bot) return jsonError("Bot not found", 404);
  if (!bot.sourceUrl) {
    return jsonError("This bot has no source URL to retrain.", 400);
  }

  if (bot.status === "crawling") {
    return NextResponse.json({
      ok: true,
      crawling: true,
      alreadyCrawling: true,
    });
  }

  // Atomic claim: a double-click (or two requests in flight) can only win once.
  const claimed = await db.bot.updateMany({
    where: {
      id: bot.id,
      agencyId: auth.user.id,
      status: { not: "crawling" },
    },
    data: {
      status: "crawling",
      lastError: null,
      crawlStartedAt: new Date(),
      crawlFinishedAt: null,
      pagesCrawled: 0,
      chunksCount: 0,
    },
  });

  if (claimed.count === 0) {
    return NextResponse.json({
      ok: true,
      crawling: true,
      alreadyCrawling: true,
    });
  }

  after(() => crawlBot(bot.id));

  return NextResponse.json({
    ok: true,
    crawling: true,
    alreadyCrawling: false,
  });
}
