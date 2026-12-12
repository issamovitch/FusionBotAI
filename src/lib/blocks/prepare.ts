import "server-only";

import sanitizeHtml from "sanitize-html";

import { parseBlocks, type WorkflowBlock } from "@/lib/blocks/schema";

const ALLOWED_TAGS = [
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "small",
  "span",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

/** Sanitizes author-supplied HTML once, before it is persisted. */
export function sanitizeCustomHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel", "title"],
      img: ["src", "alt", "width", "height", "loading"],
      "*": ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
      img: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, loading: "lazy" },
      }),
    },
  });
}

function sanitizeBlock(block: WorkflowBlock): WorkflowBlock | null {
  if (block.type === "embed" && block.html) {
    const html = sanitizeCustomHtml(block.html).trim();
    return html ? { ...block, html } : null;
  }
  return block;
}

/**
 * Validates and sanitizes outbound blocks before they are stored. Invalid
 * blocks are dropped individually so one bad block can't break a whole
 * message.
 *
 * Link previews are deliberately not fetched here: the caller merges cached
 * previews and enriches the message in the background, so saving a reply never
 * waits on a third-party site.
 */
export async function prepareBlocksForStorage(
  raw: unknown,
): Promise<WorkflowBlock[]> {
  return parseBlocks(raw)
    .map(sanitizeBlock)
    .filter((block): block is WorkflowBlock => block !== null);
}
