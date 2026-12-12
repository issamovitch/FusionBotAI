import "server-only";

import {
  freeRepliesCap,
  freeUsageState,
  freeUsageWindow,
  recordFreeReply,
  type FreeUsageRecord,
  type FreeUsageState,
  type FreeUsageStore,
} from "@/lib/ai/free-usage";
import { db } from "@/lib/db";
import { sendFreeUsageEmail } from "@/lib/email";

const prismaStore: FreeUsageStore = {
  async increment({ botId, period }): Promise<FreeUsageRecord> {
    return db.botAiUsage.upsert({
      where: { botId_period: { botId, period } },
      create: { botId, period, replies: 1 },
      update: { replies: { increment: 1 } },
      select: { replies: true, alert80At: true, alert100At: true },
    });
  },

  async claimAlert({ botId, period, level, at }): Promise<boolean> {
    if (level === 80) {
      const result = await db.botAiUsage.updateMany({
        where: { botId, period, alert80At: null },
        data: { alert80At: at },
      });
      return result.count > 0;
    }

    const result = await db.botAiUsage.updateMany({
      where: { botId, period, alert100At: null },
      data: { alert100At: at },
    });
    return result.count > 0;
  },
};

/** Current free reply usage for the dashboard and the chat route. */
export async function currentFreeUsage(
  bot: { id: string; createdAt: Date },
  now: Date = new Date(),
): Promise<FreeUsageState> {
  const window = freeUsageWindow(bot.createdAt, now);
  const cap = freeRepliesCap();
  const row = await db.botAiUsage.findUnique({
    where: { botId_period: { botId: bot.id, period: window.period } },
    select: { replies: true },
  });

  return freeUsageState({
    createdAt: bot.createdAt,
    replies: row?.replies ?? 0,
    cap,
    now,
  });
}

/**
 * Counts one AI-generated reply for a free bot and emails the owner exactly
 * once at 80% and once at the cap. Call this only after an AI answer was
 * stored; workflow, keyword and fallback messages never reach it.
 */
export async function recordBotFreeReply({
  botId,
  botName,
  ownerEmail,
  createdAt,
  now = new Date(),
}: {
  botId: string;
  botName: string;
  ownerEmail: string | null;
  createdAt: Date;
  now?: Date;
}): Promise<FreeUsageState> {
  const window = freeUsageWindow(createdAt, now);
  const cap = freeRepliesCap();

  const { record } = await recordFreeReply({
    store: prismaStore,
    botId,
    period: window.period,
    cap,
    now,
    notify: (level, usage) => {
      if (!ownerEmail) return;
      // Fire and forget: SMTP latency must never delay the visitor's reply.
      void sendFreeUsageEmail(ownerEmail, {
        level,
        botName,
        botId,
        used: usage.replies,
        cap,
        resetsLabel: window.resetsLabel,
      }).catch(() => undefined);
    },
  });

  return freeUsageState({
    createdAt,
    replies: record.replies,
    cap,
    now,
  });
}
