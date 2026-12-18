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

  try {
    const {
      processKnowledgeFile,
      recoverStuckKnowledgeFiles,
      requeueOutdatedKnowledgeFiles,
    } = await import("@/lib/knowledge/process");
    const recovery = await recoverStuckKnowledgeFiles();
    const outdatedIds = await requeueOutdatedKnowledgeFiles();
    const requeuedIds = [...recovery.requeuedIds, ...outdatedIds];
    for (const fileId of requeuedIds) {
      void processKnowledgeFile(fileId).catch((error) => {
        console.error(
          `[startup] could not requeue Knowledge Base file ${fileId}:`,
          error instanceof Error ? error.message : "unknown error",
        );
      });
    }
    if (requeuedIds.length > 0 || recovery.failedCount > 0) {
      console.log(
        `[startup] Knowledge Base recovery: ${requeuedIds.length} requeued (${outdatedIds.length} outdated index), ${recovery.failedCount} marked failed`,
      );
    }
  } catch (error) {
    console.error("[startup] could not recover Knowledge Base files:", error);
  }
}
