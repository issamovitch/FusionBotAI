import { INTERRUPTED_MESSAGE } from "@/lib/bots/messages";

/**
 * Runs once when a Next.js server instance starts.
 *
 * Crawls run inside the server via `after()`, so a crash or restart can leave
 * a bot in `crawling`. Mark those (and any pre-upgrade `queued` bots) as failed
 * so the dashboard offers Retrain instead of polling forever.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  try {
    const { db } = await import("@/lib/db");
    const result = await db.bot.updateMany({
      where: { status: { in: ["queued", "crawling"] } },
      data: {
        status: "failed",
        lastError: INTERRUPTED_MESSAGE,
        crawlFinishedAt: new Date(),
      },
    });

    if (result.count > 0) {
      console.log(
        `[startup] marked ${result.count} interrupted bot crawl(s) as failed`,
      );
    }
  } catch (error) {
    // Never block server startup on this cleanup.
    console.error("[startup] could not reset interrupted crawls:", error);
  }
}
