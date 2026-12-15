/**
 * Settings of the Phase 5 content nodes: media, link, card, carousel, list,
 * embed and typing delay.
 *
 * The same readers run in the builder, on Save and in the runtime, so a node
 * never crashes the flow because of a malformed stored config.
 */

import { z } from "zod";

import { flowButtonSchema } from "@/lib/flows/message-payload";
import { readRawButtons } from "@/lib/flows/node-config";

const mediaUrl = z.string().max(2_000);
const caption = z.string().max(1_000);

export const mediaNodeConfigSchema = z.object({
  /** UI hint only; the runtime uses `url`. */
  source: z.enum(["url", "upload"]).default("url"),
  url: mediaUrl.default(""),
  caption: caption.default(""),
  fileName: z.string().max(255).default(""),
});

export const linkNodeConfigSchema = z.object({
  text: z.string().max(1_000).default(""),
  url: mediaUrl.default(""),
  title: z.string().max(200).default(""),
  description: z.string().max(500).default(""),
  imageUrl: mediaUrl.default(""),
});

export const cardSchema = z.object({
  imageUrl: mediaUrl.default(""),
  title: z
    .string()
    .max(120, "Keep the card title under 120 characters.")
    .refine(
      (value) => value.trim().length > 0,
      "Every card needs a title.",
    ),
  text: z.string().max(1_000).default(""),
  buttons: z.array(flowButtonSchema).max(10).default([]),
});

export const carouselNodeConfigSchema = z.object({
  cards: z
    .array(cardSchema)
    .min(1, "Add at least one card.")
    .max(10, "Keep it to 10 cards."),
});

export const listItemSchema = z.object({
  title: z
    .string()
    .max(120, "Keep the item title under 120 characters.")
    .refine(
      (value) => value.trim().length > 0,
      "Every list item needs a title.",
    ),
  text: z.string().max(500).default(""),
  imageUrl: mediaUrl.default(""),
});

export const listNodeConfigSchema = z.object({
  header: z.string().max(200).default(""),
  text: z.string().max(1_000).default(""),
  items: z
    .array(listItemSchema)
    .min(1, "Add at least one list item.")
    .max(10, "Keep it to 10 items."),
});

export const embedNodeConfigSchema = z.object({
  mode: z.enum(["url", "html"]).default("url"),
  url: mediaUrl.default(""),
  html: z.string().max(20_000, "Keep the HTML under 20,000 characters.").default(""),
  height: z.coerce
    .number()
    .int()
    .min(120, "Use a height of at least 120 pixels.")
    .max(800, "Keep the height at 800 pixels or less.")
    .default(320),
});

export const typingDelayNodeConfigSchema = z.object({
  seconds: z.coerce
    .number()
    .min(0.5, "Use at least half a second.")
    .max(10, "Keep the delay at 10 seconds or less.")
    .default(1.5),
});

export type MediaNodeConfig = z.infer<typeof mediaNodeConfigSchema>;
export type LinkNodeConfig = z.infer<typeof linkNodeConfigSchema>;
export type CardConfig = z.infer<typeof cardSchema>;
export type CarouselNodeConfig = z.infer<typeof carouselNodeConfigSchema>;
export type ListItemConfig = z.infer<typeof listItemSchema>;
export type ListNodeConfig = z.infer<typeof listNodeConfigSchema>;
export type EmbedNodeConfig = z.infer<typeof embedNodeConfigSchema>;
export type TypingDelayNodeConfig = z.infer<
  typeof typingDelayNodeConfigSchema
>;

function asRecord(config: unknown): Record<string, unknown> {
  return config && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function readCardRecord(value: unknown): CardConfig {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    imageUrl: asText(raw.imageUrl),
    title: asText(raw.title),
    text: asText(raw.text),
    buttons: readRawButtons(raw.buttons),
  };
}

export function readMediaConfig(config: unknown): MediaNodeConfig {
  const raw = asRecord(config);
  return {
    source: raw.source === "upload" ? "upload" : "url",
    url: asText(raw.url),
    caption: asText(raw.caption),
    fileName: asText(raw.fileName),
  };
}

export function readLinkConfig(config: unknown): LinkNodeConfig {
  const raw = asRecord(config);
  return {
    text: asText(raw.text),
    url: asText(raw.url),
    title: asText(raw.title),
    description: asText(raw.description),
    imageUrl: asText(raw.imageUrl),
  };
}

export function readCardConfig(config: unknown): CardConfig {
  return readCardRecord(asRecord(config));
}

export function readCarouselConfig(config: unknown): CarouselNodeConfig {
  const raw = asRecord(config);
  return {
    cards: Array.isArray(raw.cards) ? raw.cards.map(readCardRecord) : [],
  };
}

export function readListConfig(config: unknown): ListNodeConfig {
  const raw = asRecord(config);
  return {
    header: asText(raw.header),
    text: asText(raw.text),
    items: Array.isArray(raw.items)
      ? raw.items.map((entry) => {
          const item =
            entry && typeof entry === "object" && !Array.isArray(entry)
              ? (entry as Record<string, unknown>)
              : {};
          return {
            title: asText(item.title),
            text: asText(item.text),
            imageUrl: asText(item.imageUrl),
          };
        })
      : [],
  };
}

export function readEmbedConfig(config: unknown): EmbedNodeConfig {
  const raw = asRecord(config);
  return {
    mode: raw.mode === "html" ? "html" : "url",
    url: asText(raw.url),
    html: asText(raw.html),
    height: asFiniteNumber(raw.height, 320),
  };
}

export function readTypingDelayConfig(config: unknown): TypingDelayNodeConfig {
  const raw = asRecord(config);
  return { seconds: asFiniteNumber(raw.seconds, 1.5) };
}
