import "server-only";

import type { Prisma } from "@prisma/client";
import { after } from "next/server";

import {
  applyCachedLinkPreviews,
  hydrateLinkPreviews,
} from "@/lib/blocks/link-preview";
import { prepareBlocksForStorage } from "@/lib/blocks/prepare";
import type { WorkflowBlock } from "@/lib/blocks/schema";
import { db } from "@/lib/db";
import { broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import type { OutboundMessage } from "@/lib/workflows/types";

function blocksChanged(before: WorkflowBlock[], current: WorkflowBlock[]) {
  return JSON.stringify(before) !== JSON.stringify(current);
}

/**
 * Runs after the response has been sent. `after` needs a request scope, so a
 * direct call is used as a fallback when this helper is reused outside a route
 * (future webhooks, scripts).
 */
function runInBackground(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task().catch(() => undefined);
  }
}

/**
 * Persists and broadcasts the replies produced by a workflow run.
 *
 * Link previews are handled in two steps so a slow third-party page can never
 * delay the reply:
 *   1. cached previews are merged and the message is saved/broadcast at once;
 *   2. uncached previews are fetched in the background, then the same message
 *      row is updated and re-broadcast with the same id.
 */
export async function persistWorkflowMessages({
  botId,
  contactId,
  channel,
  messages,
  isTest = false,
}: {
  botId: string;
  contactId: string;
  channel: string;
  messages: OutboundMessage[];
  /**
   * Test-chat replies are stored for the test contact but never broadcast (the
   * panel is not a realtime consumer) and skip link-preview enrichment.
   */
  isTest?: boolean;
}): Promise<RealtimeMessage[]> {
  const events: RealtimeMessage[] = [];

  for (const outbound of messages) {
    const prepared = await prepareBlocksForStorage(outbound.blocks);
    const blocks = isTest ? prepared : await applyCachedLinkPreviews(prepared);

    const row = await db.message.create({
      data: {
        contactId,
        botId,
        channel,
        role: "assistant",
        content: outbound.text,
        parts: blocks as Prisma.InputJsonValue,
      },
      select: { id: true, createdAt: true },
    });

    const event: RealtimeMessage = {
      id: row.id,
      role: "assistant",
      content: outbound.text,
      senderName: null,
      createdAt: row.createdAt.toISOString(),
      tokensIn: 0,
      tokensOut: 0,
      blocks,
    };
    events.push(event);

    if (isTest) continue;

    await broadcastMessage({ botId, contactId, message: event });

    if (blocks.some((block) => block.type === "link")) {
      runInBackground(async () => {
        try {
          const enriched = await hydrateLinkPreviews(blocks);
          if (!blocksChanged(blocks, enriched)) return;

          await db.message.update({
            where: { id: row.id },
            data: { parts: enriched as Prisma.InputJsonValue },
          });

          await broadcastMessage({
            botId,
            contactId,
            message: { ...event, blocks: enriched },
          });
        } catch {
          // Preview enrichment is best-effort; the plain link card stays.
        }
      });
    }
  }

  return events;
}
