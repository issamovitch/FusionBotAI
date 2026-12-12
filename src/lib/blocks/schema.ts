/**
 * Rich message block schema.
 *
 * This module is shared by the server (validation + persistence) and the
 * clients (widget + dashboard rendering). It must stay free of Node-only and
 * React imports so it can be bundled anywhere.
 */

import { z } from "zod";

export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const httpUrl = z
  .string()
  .trim()
  .min(1, "A URL is required.")
  .max(2048)
  .refine(isHttpUrl, "Only http:// and https:// URLs are allowed.");

const label = z.string().trim().min(1).max(160);

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

export const buttonSchema = z
  .object({
    label: z.string().trim().min(1, "Button text is required.").max(80),
    action: z.enum(["url", "reply", "workflow"]).default("reply"),
    /** For `action: "url"`. */
    url: httpUrl.optional(),
    /** For `action: "reply"` — the text sent back as the visitor's message. */
    value: z.string().trim().min(1).max(500).optional(),
    /** For `action: "workflow"`. */
    workflowId: z.string().trim().min(1).max(64).optional(),
  })
  .superRefine((button, ctx) => {
    if (button.action === "url" && !button.url) {
      ctx.addIssue({
        code: "custom",
        message: "URL buttons need a URL.",
        path: ["url"],
      });
    }
    if (button.action === "workflow" && !button.workflowId) {
      ctx.addIssue({
        code: "custom",
        message: "Workflow buttons need a workflow id.",
        path: ["workflowId"],
      });
    }
  });

export type BlockButton = z.infer<typeof buttonSchema>;

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const cardSchema = z.object({
  title: label,
  subtitle: z.string().trim().max(200).optional(),
  text: z.string().trim().max(2000).optional(),
  imageUrl: httpUrl.optional(),
  url: httpUrl.optional(),
  buttons: z.array(buttonSchema).max(3).optional(),
});

export type CardBlock = z.infer<typeof cardSchema>;

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

const textBlock = z.object({
  type: z.literal("text"),
  /** Markdown, already interpolated by the workflow engine. */
  text: z.string().trim().min(1).max(8000),
});

const imageBlock = z.object({
  type: z.literal("image"),
  url: httpUrl,
  alt: z.string().trim().max(300).optional(),
});

const gifBlock = z.object({
  type: z.literal("gif"),
  url: httpUrl,
  alt: z.string().trim().max(300).optional(),
});

const videoBlock = z.object({
  type: z.literal("video"),
  /** YouTube/Vimeo page URL or a direct video file (mp4/webm/ogg). */
  url: httpUrl,
  caption: z.string().trim().max(300).optional(),
});

const audioBlock = z.object({
  type: z.literal("audio"),
  url: httpUrl,
  title: z.string().trim().max(200).optional(),
});

const fileBlock = z.object({
  type: z.literal("file"),
  url: httpUrl,
  name: z.string().trim().min(1).max(200),
  size: z.number().int().nonnegative().max(1024 ** 3).optional(),
});

const linkBlock = z.object({
  type: z.literal("link"),
  url: httpUrl,
  /** Filled server-side from the page metadata; all optional. */
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(600).optional(),
  imageUrl: httpUrl.optional(),
});

const buttonsBlock = z.object({
  type: z.literal("buttons"),
  text: z.string().trim().max(2000).optional(),
  buttons: z.array(buttonSchema).min(1).max(6),
});

const quickRepliesBlock = z.object({
  type: z.literal("quick_replies"),
  text: z.string().trim().max(2000).optional(),
  replies: z.array(z.string().trim().min(1).max(160)).min(1).max(10),
});

const cardBlock = z.object({
  type: z.literal("card"),
  card: cardSchema,
});

const carouselBlock = z.object({
  type: z.literal("carousel"),
  cards: z.array(cardSchema).min(1).max(10),
});

const listBlock = z.object({
  type: z.literal("list"),
  text: z.string().trim().max(2000).optional(),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().max(300).optional(),
        /** Sent back as the visitor's message when clicked. */
        value: z.string().trim().max(500).optional(),
        url: httpUrl.optional(),
      }),
    )
    .min(1)
    .max(10),
});

const productCardBlock = z.object({
  type: z.literal("product_card"),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).optional(),
  imageUrl: httpUrl.optional(),
  /** Price in euro cents? No — a number of euros, e.g. 19.99. */
  price: z.number().nonnegative().max(1_000_000_000),
  currency: z.literal("EUR").default("EUR"),
  /** Where the buy button goes. */
  url: httpUrl.optional(),
  buyLabel: z.string().trim().max(80).optional(),
});

const mapBlock = z
  .object({
    type: z.literal("map"),
    address: z.string().trim().min(1).max(400).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    label: z.string().trim().max(200).optional(),
    zoom: z.number().int().min(1).max(19).optional(),
  })
  .superRefine((map, ctx) => {
    const hasAddress = Boolean(map.address);
    const hasCoords =
      map.latitude !== undefined && map.longitude !== undefined;
    if (!hasAddress && !hasCoords) {
      ctx.addIssue({
        code: "custom",
        message: "A map needs an address or both latitude and longitude.",
      });
    }
    if (
      (map.latitude === undefined) !== (map.longitude === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Latitude and longitude must be provided together.",
      });
    }
  });

const embedBlock = z
  .object({
    type: z.literal("embed"),
    /** Render this URL in an iframe. */
    url: httpUrl.optional(),
    /** Or render sandboxed custom HTML. Sanitized on the server. */
    html: z.string().trim().min(1).max(20_000).optional(),
    height: z.number().int().min(120).max(1000).optional(),
    title: z.string().trim().max(120).optional(),
  })
  .superRefine((embed, ctx) => {
    if (Boolean(embed.url) === Boolean(embed.html)) {
      ctx.addIssue({
        code: "custom",
        message: "An embed needs exactly one of url or html.",
      });
    }
  });

const typingDelayBlock = z.object({
  type: z.literal("typing_delay"),
  delayMs: z.number().int().min(0).max(15_000),
});

export const blockSchema = z.union([
  textBlock,
  imageBlock,
  gifBlock,
  videoBlock,
  audioBlock,
  fileBlock,
  linkBlock,
  buttonsBlock,
  quickRepliesBlock,
  cardBlock,
  carouselBlock,
  listBlock,
  productCardBlock,
  mapBlock,
  embedBlock,
  typingDelayBlock,
]);

export const blocksSchema = z.array(blockSchema).min(1).max(30);

export type WorkflowBlock = z.infer<typeof blockSchema>;
export type WorkflowBlockType = WorkflowBlock["type"];

/** Keeps valid blocks and silently drops malformed ones (old/AI messages). */
export function parseBlocks(value: unknown): WorkflowBlock[] {
  if (!Array.isArray(value)) return [];
  const blocks: WorkflowBlock[] = [];
  for (const item of value.slice(0, 30)) {
    const parsed = blockSchema.safeParse(item);
    if (parsed.success) blocks.push(parsed.data);
  }
  return blocks;
}

export function isTypingBlock(
  block: WorkflowBlock,
): block is Extract<WorkflowBlock, { type: "typing_delay" }> {
  return block.type === "typing_delay";
}
