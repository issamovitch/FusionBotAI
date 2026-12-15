/**
 * Payloads exchanged over Centrifugo.
 *
 * Keep these channel-agnostic: the web widget, the dashboard and any future
 * channel (WhatsApp, Telegram, e-mail…) all publish and consume the same
 * shapes, so a new integration only has to call the `realtime/events` helpers.
 */

import type { MessagePayload } from "@/lib/flows/message-payload";

export type RealtimeRole = "user" | "assistant" | "admin";

export type RealtimeMessage = {
  id: string;
  role: RealtimeRole;
  content: string;
  senderName: string | null;
  createdAt: string;
  tokensIn: number;
  tokensOut: number;
  /** Provider model id that answered; shown in the contact page. */
  model?: string | null;
  /** Rendered flow payload (text/buttons/quick replies). */
  payload?: MessagePayload;
  /** Reveal after this many ms with a typing indicator (new turns only). */
  delayBeforeMs?: number;
  /** Echoed only for the sender, so the widget can replace its optimistic bubble. */
  clientId?: string;
};

export type RealtimeEvent =
  | {
      type: "message";
      botId: string;
      contactId: string;
      message: RealtimeMessage;
    }
  | {
      type: "contacts";
      botId: string;
      contactId: string;
      /** Role of the message that triggered the update, when there is one. */
      role?: RealtimeRole;
    }
  | {
      type: "handoff";
      botId: string;
      contactId: string;
      /** True while the conversation is paused for a human agent. */
      active: boolean;
    }
  | {
      type: "conversation_deleted";
      botId: string;
      contactId: string;
    };

export type RealtimeTokenResponse = {
  token?: string;
  url?: string;
  contactId?: string | null;
  disabled?: boolean;
  error?: string;
};
