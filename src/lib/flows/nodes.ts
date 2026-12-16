/**
 * Node catalog used by the builder, validation and runtime.
 *
 * Labels, hints and outputs mirror the Flows spec so the canvas palette and
 * the API never disagree about what a node can do.
 */

import type { FlowStepType } from "@/lib/flows/types";

export type FlowNodeCategory = "content" | "logic" | "action";

export const FLOW_NODE_CATEGORY_LABELS: Record<FlowNodeCategory, string> = {
  content: "Content",
  logic: "Logic",
  action: "Actions",
};

export type FlowNodeOutput = {
  id: string;
  label: string;
};

export type FlowNodeMeta = {
  label: string;
  hint: string;
  category: FlowNodeCategory;
  /**
   * Named outputs. Empty for Condition (rules are dynamic) and for terminal
   * nodes such as Handoff.
   */
  outputs: FlowNodeOutput[];
};

const NEXT_OUTPUT: FlowNodeOutput[] = [{ id: "next", label: "Next" }];

export const FLOW_NODE_META: Record<FlowStepType, FlowNodeMeta> = {
  text: {
    label: "Text",
    hint: "Text with markdown and variables",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  image: {
    label: "Image",
    hint: "An image (upload or URL)",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  gif: {
    label: "GIF",
    hint: "A GIF picked from Giphy search",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  video: {
    label: "Video",
    hint: "A video (upload, URL or YouTube/Vimeo)",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  audio: {
    label: "Audio",
    hint: "An audio file (upload or URL)",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  file: {
    label: "File",
    hint: "A downloadable file (upload or URL)",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  link: {
    label: "Link",
    hint: "A link with preview",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  buttons: {
    label: "Buttons",
    hint: "Text plus buttons",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  quick_replies: {
    label: "Quick replies",
    hint: "Short reply chips",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  card: {
    label: "Card",
    hint: "One card with image, title, text and buttons",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  carousel: {
    label: "Carousel",
    hint: "Several cards side by side",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  list: {
    label: "List",
    hint: "Items with a title, text and optional image",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  embed: {
    label: "Embed",
    hint: "Iframe or custom HTML, sandboxed",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  typing_delay: {
    label: "Typing delay",
    hint: "A pause with the typing indicator",
    category: "content",
    outputs: NEXT_OUTPUT,
  },
  condition: {
    label: "Condition",
    hint: "Branch by comparing variables",
    category: "logic",
    outputs: [],
  },
  ai: {
    label: "AI",
    hint: "Run a prompt and save text or structured fields",
    category: "logic",
    outputs: [
      { id: "success", label: "Success" },
      { id: "error", label: "Error" },
    ],
  },
  set_variable: {
    label: "Set variable",
    hint: "Set a variable to a value, variable or formula",
    category: "logic",
    outputs: NEXT_OUTPUT,
  },
  api_request: {
    label: "API request",
    hint: "Call an API and map response fields to variables",
    category: "logic",
    outputs: [
      { id: "success", label: "Success" },
      { id: "error", label: "Error" },
    ],
  },
  run_flow: {
    label: "Run flow",
    hint: "Run another flow of this bot",
    category: "logic",
    outputs: NEXT_OUTPUT,
  },
  update_contact: {
    label: "Update contact",
    hint: "Set contact fields, custom attributes and tags",
    category: "action",
    outputs: NEXT_OUTPUT,
  },
  send_email: {
    label: "Send email",
    hint: "Email the owner, a fixed address or the contact",
    category: "action",
    outputs: NEXT_OUTPUT,
  },
  handoff: {
    label: "Handoff to human",
    hint: "Pause the bot and notify the owner",
    category: "action",
    // The conversation moves to a human: the flow ends here.
    outputs: [],
  },
  stripe_checkout: {
    label: "Stripe checkout",
    hint: "Create a checkout for EUR products and send the pay button",
    category: "action",
    outputs: [
      { id: "next", label: "Next" },
      { id: "success", label: "Success" },
      { id: "cancelled", label: "Cancelled" },
    ],
  },
};
