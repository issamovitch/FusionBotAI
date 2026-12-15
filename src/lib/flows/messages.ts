import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import type { MessagePayload } from "@/lib/flows/message-payload";
import { broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";

export type OutgoingMessage = {
  text: string;
  payload: MessagePayload;
  /** Revealed after a typing indicator; never persisted as a delay. */
  delayBeforeMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  model?: string | null;
};

/**
 * Stores one flow/AI reply and broadcasts it to the widget and dashboard.
 * Test-chat replies are stored but never broadcast.
 */
export async function persistFlowMessages({
  botId,
  contactId,
  channel,
  messages,
  isTest = false,
}: {
  botId: string;
  contactId: string;
  channel: string;
  messages: OutgoingMessage[];
  isTest?: boolean;
}): Promise<RealtimeMessage[]> {
  const events: RealtimeMessage[] = [];
  /** Real time at which each message becomes visible to other clients. */
  let elapsedMs = 0;

  for (const message of messages) {
    const delay = Math.max(0, message.delayBeforeMs ?? 0);
    elapsedMs += delay;

    const row = await db.message.create({
      data: {
        contactId,
        botId,
        channel,
        role: "assistant",
        content: message.text,
        payload: message.payload as unknown as Prisma.InputJsonValue,
        tokensIn: message.tokensIn ?? 0,
        tokensOut: message.tokensOut ?? 0,
        ...(message.model ? { aiModel: message.model, aiReply: true } : {}),
      },
      select: { id: true, createdAt: true },
    });

    const event: RealtimeMessage = {
      id: row.id,
      role: "assistant",
      content: message.text,
      senderName: null,
      createdAt: row.createdAt.toISOString(),
      tokensIn: message.tokensIn ?? 0,
      tokensOut: message.tokensOut ?? 0,
      ...(message.model ? { model: message.model } : {}),
      ...(delay > 0 ? { delayBeforeMs: delay } : {}),
      payload: message.payload,
    };
    events.push(event);

    if (!isTest) {
      if (elapsedMs > 0) {
        // Delay live updates so every open widget/dashboard follows the same
        // reveal order as the POST response.
        const timer = setTimeout(() => {
          void broadcastMessage({ botId, contactId, message: event }).catch(
            (error) => {
              console.error(
                "[flows] Delayed broadcast failed:",
                error instanceof Error ? error.message : "unknown error",
              );
            },
          );
        }, elapsedMs);
        timer.unref?.();
      } else {
        await broadcastMessage({ botId, contactId, message: event });
      }
    }
  }

  return events;
}
