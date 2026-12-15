import "server-only";

import { botChannel, conversationChannel } from "@/lib/realtime/config";
import { publishRealtime } from "@/lib/realtime/publish";
import type { RealtimeMessage } from "@/lib/realtime/types";

/**
 * Single entry point for every message, whichever channel wrote it.
 *
 * The web widget, the dashboard reply box and (in the future) WhatsApp or
 * Telegram webhooks should all call this after persisting a message, so live
 * delivery never depends on where the message came from.
 */
export async function broadcastMessage({
  botId,
  contactId,
  message,
}: {
  botId: string;
  contactId: string;
  message: RealtimeMessage;
}): Promise<void> {
  await publishRealtime([
    {
      channel: conversationChannel(contactId),
      data: { type: "message", botId, contactId, message },
    },
    {
      channel: botChannel(botId),
      data: { type: "contacts", botId, contactId, role: message.role },
    },
  ]);
}

/** Contact-list metadata changed (new contact, new last-seen, new count). */
export async function broadcastContactsChanged({
  botId,
  contactId,
}: {
  botId: string;
  contactId: string;
}): Promise<void> {
  await publishRealtime([
    {
      channel: botChannel(botId),
      data: { type: "contacts", botId, contactId },
    },
  ]);
}

/** Handoff mode switched on or off for one conversation. */
export async function broadcastHandoffChanged({
  botId,
  contactId,
  active,
}: {
  botId: string;
  contactId: string;
  active: boolean;
}): Promise<void> {
  await publishRealtime([
    {
      channel: conversationChannel(contactId),
      data: { type: "handoff", botId, contactId, active },
    },
    {
      channel: botChannel(botId),
      data: { type: "contacts", botId, contactId },
    },
  ]);
}

/** A visitor deleted their conversation; dashboards should clear the thread. */
export async function broadcastConversationDeleted({
  botId,
  contactId,
}: {
  botId: string;
  contactId: string;
}): Promise<void> {
  await publishRealtime([
    {
      channel: conversationChannel(contactId),
      data: { type: "conversation_deleted", botId, contactId },
    },
    {
      channel: botChannel(botId),
      data: { type: "contacts", botId, contactId },
    },
  ]);
}

export type { RealtimeMessage };
