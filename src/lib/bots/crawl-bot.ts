import "server-only";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { embedTexts } from "@/lib/ai";
import { toVectorLiteral } from "@/lib/ai/embeddings";
import { crawlSite } from "@/lib/crawl";
import { chunksForPage } from "@/lib/crawl/chunk";
import { db } from "@/lib/db";

/**
 * Crawl, chunk and embed one bot. Scheduled with `after()` from the route
 * handlers, so the HTTP response is sent first and this runs in the Next.js
 * server process.
 *
 * One crawl per bot is enforced by the routes: they atomically move the bot to
 * `crawling` before scheduling this function.
 */

const CRAWL_MAX_PAGES = 30;

async function markFailed(botId: string, message: string): Promise<void> {
  await db.bot
    .updateMany({
      // Do not overwrite a newer crawl that was claimed while this one ran.
      where: { id: botId, status: "crawling" },
      data: {
        status: "failed",
        lastError: message.slice(0, 1_000),
        crawlFinishedAt: new Date(),
      },
    })
    // The bot may have been deleted while it was crawling.
    .catch(() => {});
}

export async function crawlBot(botId: string): Promise<void> {
  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { id: true, sourceUrl: true, status: true },
  });
  if (!bot) return;

  // The startup cleanup marks interrupted crawls as failed; do not resurrect
  // a bot that is no longer expected to be crawling.
  if (bot.status !== "crawling") return;

  if (!bot.sourceUrl) {
    await markFailed(bot.id, "This bot has no source URL to crawl.");
    return;
  }

  try {
    // Keep the dashboard roughly in sync without writing on every page.
    let lastProgressAt = 0;
    const pages = await crawlSite(bot.sourceUrl, {
      maxPages: CRAWL_MAX_PAGES,
      onProgress: async ({ crawled }) => {
        const now = Date.now();
        if (now - lastProgressAt < 2_000) return;
        lastProgressAt = now;
        await db.bot
          .update({ where: { id: bot.id }, data: { pagesCrawled: crawled } })
          .catch(() => {});
      },
    });

    if (pages.length === 0) {
      throw new Error(
        "No readable pages found. Check that the URL opens in a browser and does not need JavaScript to render.",
      );
    }

    const chunks = pages.flatMap((page) => chunksForPage(page));
    if (chunks.length === 0) {
      throw new Error("The crawled pages had no text to index.");
    }

    const vectors = await embedTexts(chunks.map((chunk) => chunk.content));
    if (vectors.length !== chunks.length) {
      throw new Error("Embedding count did not match the number of chunks.");
    }

    // Swap the index atomically: old chunks stay searchable until the new set
    // is fully written.
    await db.$transaction(
      async (tx) => {
        await tx.chunk.deleteMany({ where: { botId: bot.id } });

        const insertBatch = 25;
        for (let start = 0; start < chunks.length; start += insertBatch) {
          const rows = chunks
            .slice(start, start + insertBatch)
            .map(
              (chunk, offset) => Prisma.sql`(
                ${randomUUID()},
                ${bot.id},
                ${chunk.content},
                ${chunk.sourceUrl},
                ${toVectorLiteral(vectors[start + offset])}::vector,
                NOW()
              )`,
            );

          await tx.$executeRaw(Prisma.sql`
            INSERT INTO "Chunk" ("id", "botId", "content", "sourceUrl", "embedding", "createdAt")
            VALUES ${Prisma.join(rows)}
          `);
        }

        await tx.bot.updateMany({
          // Only finish the crawl that is still current. If Retrain claimed the
          // bot mid-transaction, its own crawl owns the final status.
          where: { id: bot.id, status: "crawling" },
          data: {
            status: "ready",
            lastError: null,
            crawlFinishedAt: new Date(),
            pagesCrawled: pages.length,
            chunksCount: chunks.length,
          },
        });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    console.log(
      `[crawl] bot ${bot.id}: ${pages.length} pages, ${chunks.length} chunks`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[crawl] bot ${bot.id} failed: ${message}`);
    await markFailed(bot.id, message);
  }
}
