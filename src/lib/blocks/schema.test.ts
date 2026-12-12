import assert from "node:assert/strict";
import test from "node:test";

import {
  blockSchema,
  blocksSchema,
  parseBlocks,
  type WorkflowBlock,
} from "@/lib/blocks/schema";

const validBlocks: WorkflowBlock[] = [
  { type: "text", text: "**Hi** {name}" },
  { type: "image", url: "https://example.com/a.png", alt: "A" },
  { type: "gif", url: "https://example.com/a.gif", alt: "A" },
  { type: "video", url: "https://youtu.be/dQw4w9WgXcQ", caption: "Video" },
  { type: "audio", url: "https://example.com/a.mp3", title: "Audio" },
  {
    type: "file",
    url: "https://example.com/a.pdf",
    name: "Guide.pdf",
    size: 1024,
  },
  { type: "link", url: "https://example.com" },
  {
    type: "buttons",
    text: "Choose",
    buttons: [
      { label: "Open", action: "url", url: "https://example.com" },
      { label: "Reply", action: "reply", value: "Yes" },
      { label: "Next flow", action: "workflow", workflowId: "wf_2" },
    ],
  },
  { type: "quick_replies", text: "Pick", replies: ["One", "Two"] },
  {
    type: "card",
    card: {
      title: "Card",
      text: "Body",
      imageUrl: "https://example.com/card.png",
      buttons: [{ label: "Buy", action: "reply", value: "Buy" }],
    },
  },
  {
    type: "carousel",
    cards: [{ title: "One" }, { title: "Two" }],
  },
  {
    type: "list",
    items: [
      { title: "Item", description: "Description", value: "Item" },
      { title: "Site", url: "https://example.com" },
    ],
  },
  {
    type: "product_card",
    name: "Pro plan",
    price: 19.99,
    currency: "EUR",
    url: "https://example.com/buy",
  },
  { type: "map", address: "Eiffel Tower, Paris" },
  { type: "map", latitude: 48.8584, longitude: 2.2945, zoom: 15 },
  { type: "embed", url: "https://example.com/embed", height: 300 },
  { type: "embed", html: "<p>Hello</p>" },
  { type: "typing_delay", delayMs: 800 },
];

test("accepts every supported block type", () => {
  for (const block of validBlocks) {
    const parsed = blockSchema.safeParse(block);
    assert.equal(
      parsed.success,
      true,
      `${block.type} should parse: ${parsed.success ? "" : parsed.error.message}`,
    );
  }
  assert.equal(blocksSchema.safeParse(validBlocks).success, true);
});

test("only http and https URLs are allowed", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://example.com/file",
    "mailto:hello@example.com",
    "not a url",
  ]) {
    const parsed = blockSchema.safeParse({ type: "image", url });
    assert.equal(parsed.success, false, `${url} must be rejected`);
  }

  assert.equal(
    blockSchema.safeParse({ type: "image", url: "http://example.com/a.png" })
      .success,
    true,
  );
  assert.equal(
    blockSchema.safeParse({ type: "image", url: "https://example.com/a.png" })
      .success,
    true,
  );
});

test("button actions require their matching fields", () => {
  assert.equal(
    blockSchema.safeParse({
      type: "buttons",
      buttons: [{ label: "No url", action: "url" }],
    }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({
      type: "buttons",
      buttons: [{ label: "No flow", action: "workflow" }],
    }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({
      type: "buttons",
      buttons: [{ label: "Reply", action: "reply" }],
    }).success,
    true,
  );
});

test("map needs an address or a complete coordinate pair", () => {
  assert.equal(blockSchema.safeParse({ type: "map" }).success, false);
  assert.equal(
    blockSchema.safeParse({ type: "map", latitude: 10 }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({ type: "map", longitude: 10 }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({ type: "map", address: "Paris" }).success,
    true,
  );
  assert.equal(
    blockSchema.safeParse({ type: "map", latitude: 48.8, longitude: 2.3 })
      .success,
    true,
  );
});

test("embed needs exactly one of url or html", () => {
  assert.equal(blockSchema.safeParse({ type: "embed" }).success, false);
  assert.equal(
    blockSchema.safeParse({
      type: "embed",
      url: "https://example.com",
      html: "<b>x</b>",
    }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({ type: "embed", html: "<b>ok</b>" }).success,
    true,
  );
});

test("typing delays are bounded", () => {
  assert.equal(
    blockSchema.safeParse({ type: "typing_delay", delayMs: 0 }).success,
    true,
  );
  assert.equal(
    blockSchema.safeParse({ type: "typing_delay", delayMs: 15_000 }).success,
    true,
  );
  assert.equal(
    blockSchema.safeParse({ type: "typing_delay", delayMs: -1 }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({ type: "typing_delay", delayMs: 15_001 }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({ type: "typing_delay", delayMs: 1.5 }).success,
    false,
  );
});

test("product cards store a positive EUR price", () => {
  assert.equal(
    blockSchema.safeParse({
      type: "product_card",
      name: "Pro",
      price: 0,
      currency: "EUR",
    }).success,
    true,
  );
  assert.equal(
    blockSchema.safeParse({
      type: "product_card",
      name: "Pro",
      price: -1,
    }).success,
    false,
  );
  assert.equal(
    blockSchema.safeParse({
      type: "product_card",
      name: "Pro",
      price: 10,
      currency: "USD",
    }).success,
    false,
  );
});

test("parseBlocks drops malformed blocks but keeps good ones", () => {
  const parsed = parseBlocks([
    { type: "text", text: "hello" },
    { type: "image", url: "javascript:alert(1)" },
    { text: "legacy Gemini part" },
    null,
    { type: "quick_replies", replies: ["Yes"] },
  ]);

  assert.deepEqual(
    parsed.map((block) => block.type),
    ["text", "quick_replies"],
  );
  assert.deepEqual(parseBlocks(undefined), []);
  assert.deepEqual(parseBlocks({ type: "text", text: "not an array" }), []);
});

test("blocks per message are capped", () => {
  const many = Array.from({ length: 40 }, (_, index) => ({
    type: "text" as const,
    text: `line ${index}`,
  }));
  assert.equal(parseBlocks(many).length, 30);
});
