/**
 * Rich message payloads produced by flow nodes.
 *
 * `Message.content` stays the plain text (history, AI context, search); the
 * payload tells the widget and the contact page how to render the message.
 */

import { z } from "zod";

import type { FlowButton } from "@/lib/flows/types";

export const flowButtonActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("url"), url: z.string().max(2_000) }),
  z.object({ type: z.literal("flow"), flowId: z.string().max(64) }),
]);

export const flowClickSaveSchema = z.discriminatedUnion("target", [
  z.object({
    target: z.literal("variable"),
    variable: z.string().max(40),
    value: z.string().max(500),
  }),
  z.object({
    target: z.literal("contact_field"),
    field: z.string().max(40),
    value: z.string().max(500),
  }),
]);

export const flowButtonSchema = z.object({
  label: z
    .string()
    .max(80)
    .refine((value) => value.trim().length > 0, "Enter a button label."),
  action: flowButtonActionSchema,
  save: flowClickSaveSchema.optional(),
});

const textPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("text"),
  text: z.string(),
});

const buttonsPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("buttons"),
  text: z.string(),
  buttons: z.array(flowButtonSchema).min(1).max(10),
});

const quickRepliesPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("quick_replies"),
  text: z.string(),
  replies: z.array(flowButtonSchema).min(1).max(10),
});

const mediaFields = {
  v: z.literal(1),
  url: z.string(),
  caption: z.string().default(""),
  fileName: z.string().default(""),
  /** Audio duration in seconds, measured while recording or read by the player. */
  duration: z.number().nonnegative().max(3600).optional(),
  /** Uploaded file size in bytes, shown on file messages. */
  fileSize: z.number().int().nonnegative().max(2_000_000_000).optional(),
};

const imagePayloadSchema = z.object({
  ...mediaFields,
  kind: z.literal("image"),
});
const gifPayloadSchema = z.object({
  ...mediaFields,
  kind: z.literal("gif"),
});
const videoPayloadSchema = z.object({
  ...mediaFields,
  kind: z.literal("video"),
});
const audioPayloadSchema = z.object({
  ...mediaFields,
  kind: z.literal("audio"),
});
const voicePayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("voice"),
  text: z.string(),
  url: z.string(),
});
const filePayloadSchema = z.object({
  ...mediaFields,
  kind: z.literal("file"),
});

const linkPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("link"),
  text: z.string().default(""),
  url: z.string(),
  title: z.string().default(""),
  description: z.string().default(""),
  imageUrl: z.string().default(""),
});

export const payloadCardSchema = z.object({
  imageUrl: z.string().default(""),
  title: z.string(),
  text: z.string().default(""),
  buttons: z.array(flowButtonSchema).max(10).default([]),
});

const cardPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("card"),
  card: payloadCardSchema,
});

const carouselPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("carousel"),
  cards: z.array(payloadCardSchema).min(1).max(10),
});

export const payloadListItemSchema = z.object({
  title: z.string(),
  text: z.string().default(""),
  imageUrl: z.string().default(""),
});

const listPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("list"),
  header: z.string().default(""),
  text: z.string().default(""),
  items: z.array(payloadListItemSchema).min(1).max(10),
});

const embedPayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal("embed"),
  url: z.string().default(""),
  html: z.string().default(""),
  height: z.number().int().min(120).max(800).default(320),
});

const messagePayloadSchema = z.discriminatedUnion("kind", [
  textPayloadSchema,
  buttonsPayloadSchema,
  quickRepliesPayloadSchema,
  imagePayloadSchema,
  gifPayloadSchema,
  videoPayloadSchema,
  audioPayloadSchema,
  voicePayloadSchema,
  filePayloadSchema,
  linkPayloadSchema,
  cardPayloadSchema,
  carouselPayloadSchema,
  listPayloadSchema,
  embedPayloadSchema,
]);

export type MessagePayload = z.infer<typeof messagePayloadSchema>;
export type PayloadButton = z.infer<typeof flowButtonSchema>;
export type PayloadCard = z.infer<typeof payloadCardSchema>;
export type PayloadListItem = z.infer<typeof payloadListItemSchema>;
export type MediaPayloadKind = "image" | "gif" | "video" | "audio" | "file";

/** Reads a stored payload; null for plain messages and malformed data. */
export function parseMessagePayload(value: unknown): MessagePayload | null {
  const parsed = messagePayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function textPayload(text: string): MessagePayload {
  return { v: 1, kind: "text", text };
}

export function buttonsPayload(
  text: string,
  buttons: FlowButton[],
): MessagePayload {
  return {
    v: 1,
    kind: "buttons",
    text,
    buttons: buttons.slice(0, 10),
  };
}

export function quickRepliesPayload(
  text: string,
  replies: FlowButton[],
): MessagePayload {
  return {
    v: 1,
    kind: "quick_replies",
    text,
    replies: replies.slice(0, 10),
  };
}

export function mediaPayload(
  kind: MediaPayloadKind,
  url: string,
  caption = "",
  fileName = "",
  extra?: { duration?: number; fileSize?: number },
): MessagePayload {
  const duration =
    typeof extra?.duration === "number" &&
    Number.isFinite(extra.duration) &&
    extra.duration >= 0
      ? Math.round(extra.duration * 100) / 100
      : undefined;
  const fileSize =
    typeof extra?.fileSize === "number" &&
    Number.isFinite(extra.fileSize) &&
    extra.fileSize >= 0
      ? Math.round(extra.fileSize)
      : undefined;
  return {
    v: 1,
    kind,
    url,
    caption,
    fileName,
    ...(duration !== undefined ? { duration } : {}),
    ...(fileSize !== undefined ? { fileSize } : {}),
  };
}

export function voicePayload(text: string, url: string): MessagePayload {
  return { v: 1, kind: "voice", text, url };
}

export function linkPayload(input: {
  text?: string;
  url: string;
  title?: string;
  description?: string;
  imageUrl?: string;
}): MessagePayload {
  return {
    v: 1,
    kind: "link",
    text: input.text ?? "",
    url: input.url,
    title: input.title ?? "",
    description: input.description ?? "",
    imageUrl: input.imageUrl ?? "",
  };
}

export function cardPayload(card: PayloadCard): MessagePayload {
  return {
    v: 1,
    kind: "card",
    card: {
      imageUrl: card.imageUrl ?? "",
      title: card.title,
      text: card.text ?? "",
      buttons: card.buttons.slice(0, 10),
    },
  };
}

export function carouselPayload(cards: PayloadCard[]): MessagePayload {
  return {
    v: 1,
    kind: "carousel",
    cards: cards.slice(0, 10).map((card) => ({
      imageUrl: card.imageUrl ?? "",
      title: card.title,
      text: card.text ?? "",
      buttons: card.buttons.slice(0, 10),
    })),
  };
}

export function listPayload(input: {
  header?: string;
  text?: string;
  items: PayloadListItem[];
}): MessagePayload {
  return {
    v: 1,
    kind: "list",
    header: input.header ?? "",
    text: input.text ?? "",
    items: input.items.slice(0, 10),
  };
}

export function embedPayload(input: {
  url?: string;
  html?: string;
  height?: number;
}): MessagePayload {
  return {
    v: 1,
    kind: "embed",
    url: input.url ?? "",
    html: input.html ?? "",
    height: input.height ?? 320,
  };
}

/** Plain text used for `Message.content`. */
export function payloadText(payload: MessagePayload): string {
  switch (payload.kind) {
    case "text":
    case "buttons":
    case "quick_replies":
    case "voice":
      return payload.text;
    case "image":
    case "gif":
    case "video":
    case "audio":
    case "file":
      return payload.caption || payload.fileName || payload.url;
    case "link":
      return payload.title || payload.url;
    case "card":
      return payload.card.title;
    case "carousel":
      return payload.cards[0]?.title || "Carousel";
    case "list":
      return (
        payload.header ||
        payload.text ||
        payload.items[0]?.title ||
        "List"
      );
    case "embed":
      return "Embedded content";
  }
}
