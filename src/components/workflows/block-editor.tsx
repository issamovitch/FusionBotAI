"use client";

import { useState } from "react";

import { RichMessage } from "@/components/blocks/rich-message";
import { IconTrash } from "@/components/ui/icons";
import {
  Field,
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import { VariablePicker } from "@/components/workflows/variable-picker";
import type {
  BlockButton,
  CardBlock,
  WorkflowBlock,
  WorkflowBlockType,
} from "@/lib/blocks/schema";
import type { WorkflowSibling } from "@/lib/workflows/builder";

const BLOCK_LABELS: Record<WorkflowBlockType, string> = {
  text: "Text",
  image: "Image",
  gif: "GIF",
  video: "Video",
  audio: "Audio",
  file: "File",
  link: "Link preview",
  buttons: "Buttons",
  quick_replies: "Quick replies",
  card: "Card",
  carousel: "Carousel",
  list: "List",
  product_card: "Product card",
  map: "Map",
  embed: "Embed",
  typing_delay: "Typing delay",
};

const BLOCK_ORDER: WorkflowBlockType[] = [
  "text",
  "buttons",
  "quick_replies",
  "card",
  "carousel",
  "list",
  "product_card",
  "image",
  "gif",
  "video",
  "audio",
  "file",
  "link",
  "map",
  "embed",
  "typing_delay",
];

function createBlock(type: WorkflowBlockType): WorkflowBlock {
  switch (type) {
    case "image":
    case "gif":
      return { type, url: "", alt: "" };
    case "video":
      return { type: "video", url: "", caption: "" };
    case "audio":
      return { type: "audio", url: "", title: "" };
    case "file":
      return { type: "file", url: "", name: "" };
    case "link":
      return { type: "link", url: "" };
    case "buttons":
      return {
        type: "buttons",
        text: "",
        buttons: [{ label: "", action: "reply", value: "" }],
      };
    case "quick_replies":
      return { type: "quick_replies", text: "", replies: [""] };
    case "card":
      return { type: "card", card: { title: "" } };
    case "carousel":
      return { type: "carousel", cards: [{ title: "" }] };
    case "list":
      return { type: "list", text: "", items: [{ title: "" }] };
    case "product_card":
      return {
        type: "product_card",
        name: "",
        price: 0,
        currency: "EUR",
      };
    case "map":
      return { type: "map", address: "", zoom: 14 };
    case "embed":
      return { type: "embed", url: "", height: 320 };
    case "typing_delay":
      return { type: "typing_delay", delayMs: 800 };
    default:
      return { type: "text", text: "" };
  }
}

function ButtonEditor({
  button,
  onChange,
  onRemove,
  workflows,
}: {
  button: BlockButton;
  onChange: (button: BlockButton) => void;
  onRemove: () => void;
  workflows: WorkflowSibling[];
}) {
  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5">
      <div className="flex items-center gap-2">
        <input
          value={button.label}
          onChange={(event) => onChange({ ...button, label: event.target.value })}
          placeholder="Button label"
          className={inputClass}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove button"
          className="shrink-0 rounded-md p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
        >
          <IconTrash />
        </button>
      </div>

      <select
        value={button.action}
        onChange={(event) =>
          onChange({
            ...button,
            action: event.target.value as BlockButton["action"],
          })
        }
        className={inputClass}
      >
        <option value="reply">Sends a message</option>
        <option value="url">Opens a URL</option>
        <option value="workflow">Starts a workflow</option>
      </select>

      {button.action === "url" ? (
        <input
          value={button.url ?? ""}
          onChange={(event) => onChange({ ...button, url: event.target.value })}
          placeholder="https://example.com"
          className={inputClass}
        />
      ) : button.action === "workflow" ? (
        <select
          value={button.workflowId ?? ""}
          onChange={(event) =>
            onChange({ ...button, workflowId: event.target.value })
          }
          className={inputClass}
        >
          <option value="">Choose a workflow…</option>
          {workflows.map((workflow) => (
            <option key={workflow.id} value={workflow.id}>
              {workflow.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          value={button.value ?? ""}
          onChange={(event) => onChange({ ...button, value: event.target.value })}
          placeholder="Text sent as the visitor"
          className={inputClass}
        />
      )}
    </div>
  );
}

function CardEditor({
  card,
  onChange,
  workflows,
}: {
  card: CardBlock;
  onChange: (card: CardBlock) => void;
  workflows: WorkflowSibling[];
}) {
  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-2.5">
      <input
        value={card.title}
        onChange={(event) => onChange({ ...card, title: event.target.value })}
        placeholder="Card title"
        className={inputClass}
      />
      <input
        value={card.subtitle ?? ""}
        onChange={(event) => onChange({ ...card, subtitle: event.target.value })}
        placeholder="Subtitle (optional)"
        className={inputClass}
      />
      <textarea
        value={card.text ?? ""}
        onChange={(event) => onChange({ ...card, text: event.target.value })}
        placeholder="Description (optional)"
        rows={2}
        className={inputClass}
      />
      <input
        value={card.imageUrl ?? ""}
        onChange={(event) => onChange({ ...card, imageUrl: event.target.value })}
        placeholder="Image URL (https://…)"
        className={inputClass}
      />
      <input
        value={card.url ?? ""}
        onChange={(event) => onChange({ ...card, url: event.target.value })}
        placeholder="Link URL (https://…)"
        className={inputClass}
      />

      <div className="space-y-2">
        {(card.buttons ?? []).map((button, index) => (
          <ButtonEditor
            key={index}
            button={button}
            workflows={workflows}
            onChange={(next) => {
              const buttons = [...(card.buttons ?? [])];
              buttons[index] = next;
              onChange({ ...card, buttons });
            }}
            onRemove={() =>
              onChange({
                ...card,
                buttons: (card.buttons ?? []).filter((_, i) => i !== index),
              })
            }
          />
        ))}
        {(card.buttons?.length ?? 0) < 3 ? (
          <button
            type="button"
            className={smallButtonClass}
            onClick={() =>
              onChange({
                ...card,
                buttons: [
                  ...(card.buttons ?? []),
                  { label: "", action: "reply", value: "" },
                ],
              })
            }
          >
            + Add card button
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TextBlockEditor({
  value,
  onChange,
  variables,
  rows = 4,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  variables: string[];
  rows?: number;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1">
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        placeholder={placeholder}
        className={inputClass}
      />
      <div className="flex justify-end">
        <VariablePicker
          variables={variables}
          onPick={(token) => onChange(`${value}${token}`)}
        />
      </div>
    </div>
  );
}

function BlockBody({
  block,
  onChange,
  variables,
  workflows,
}: {
  block: WorkflowBlock;
  onChange: (block: WorkflowBlock) => void;
  variables: string[];
  workflows: WorkflowSibling[];
}) {
  switch (block.type) {
    case "text":
      return (
        <TextBlockEditor
          value={block.text}
          onChange={(text) => onChange({ ...block, text })}
          variables={variables}
          placeholder="Message text… Use **markdown** and {variables}."
        />
      );

    case "image":
    case "gif":
      return (
        <div className="space-y-2">
          <input
            value={block.url}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="Image URL (https://…)"
            className={inputClass}
          />
          <input
            value={block.alt ?? ""}
            onChange={(event) => onChange({ ...block, alt: event.target.value })}
            placeholder="Alt text (optional)"
            className={inputClass}
          />
        </div>
      );

    case "video":
      return (
        <div className="space-y-2">
          <input
            value={block.url}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="YouTube/Vimeo or .mp4 URL"
            className={inputClass}
          />
          <input
            value={block.caption ?? ""}
            onChange={(event) =>
              onChange({ ...block, caption: event.target.value })
            }
            placeholder="Caption (optional)"
            className={inputClass}
          />
        </div>
      );

    case "audio":
      return (
        <div className="space-y-2">
          <input
            value={block.url}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="Audio URL (.mp3, .ogg…)"
            className={inputClass}
          />
          <input
            value={block.title ?? ""}
            onChange={(event) =>
              onChange({ ...block, title: event.target.value })
            }
            placeholder="Title (optional)"
            className={inputClass}
          />
        </div>
      );

    case "file":
      return (
        <div className="space-y-2">
          <input
            value={block.url}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="File URL (https://…)"
            className={inputClass}
          />
          <input
            value={block.name}
            onChange={(event) => onChange({ ...block, name: event.target.value })}
            placeholder="File name"
            className={inputClass}
          />
        </div>
      );

    case "link":
      return (
        <input
          value={block.url}
          onChange={(event) => onChange({ ...block, url: event.target.value })}
          placeholder="Page URL — the preview is built automatically"
          className={inputClass}
        />
      );

    case "buttons":
      return (
        <div className="space-y-2">
          <TextBlockEditor
            value={block.text ?? ""}
            onChange={(text) => onChange({ ...block, text })}
            variables={variables}
            rows={2}
            placeholder="Message above the buttons (optional)"
          />
          {block.buttons.map((button, index) => (
            <ButtonEditor
              key={index}
              button={button}
              workflows={workflows}
              onChange={(next) => {
                const buttons = [...block.buttons];
                buttons[index] = next;
                onChange({ ...block, buttons });
              }}
              onRemove={() =>
                onChange({
                  ...block,
                  buttons: block.buttons.filter((_, i) => i !== index),
                })
              }
            />
          ))}
          {block.buttons.length < 6 ? (
            <button
              type="button"
              className={smallButtonClass}
              onClick={() =>
                onChange({
                  ...block,
                  buttons: [
                    ...block.buttons,
                    { label: "", action: "reply", value: "" },
                  ],
                })
              }
            >
              + Add button
            </button>
          ) : null}
        </div>
      );

    case "quick_replies":
      return (
        <div className="space-y-2">
          <TextBlockEditor
            value={block.text ?? ""}
            onChange={(text) => onChange({ ...block, text })}
            variables={variables}
            rows={2}
            placeholder="Message above the replies (optional)"
          />
          {block.replies.map((reply, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                value={reply}
                onChange={(event) => {
                  const replies = [...block.replies];
                  replies[index] = event.target.value;
                  onChange({ ...block, replies });
                }}
                placeholder="Quick reply"
                className={inputClass}
              />
              <button
                type="button"
                aria-label="Remove reply"
                onClick={() =>
                  onChange({
                    ...block,
                    replies: block.replies.filter((_, i) => i !== index),
                  })
                }
                className="shrink-0 rounded-md p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <IconTrash />
              </button>
            </div>
          ))}
          {block.replies.length < 10 ? (
            <button
              type="button"
              className={smallButtonClass}
              onClick={() =>
                onChange({ ...block, replies: [...block.replies, ""] })
              }
            >
              + Add reply
            </button>
          ) : null}
        </div>
      );

    case "card":
      return (
        <CardEditor
          card={block.card}
          workflows={workflows}
          onChange={(card) => onChange({ ...block, card })}
        />
      );

    case "carousel":
      return (
        <div className="space-y-2">
          {block.cards.map((card, index) => (
            <div key={index} className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-500">
                  Card {index + 1}
                </span>
                {block.cards.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...block,
                        cards: block.cards.filter((_, i) => i !== index),
                      })
                    }
                    className="text-[11px] font-semibold text-red-600"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <CardEditor
                card={card}
                workflows={workflows}
                onChange={(next) => {
                  const cards = [...block.cards];
                  cards[index] = next;
                  onChange({ ...block, cards });
                }}
              />
            </div>
          ))}
          {block.cards.length < 10 ? (
            <button
              type="button"
              className={smallButtonClass}
              onClick={() =>
                onChange({ ...block, cards: [...block.cards, { title: "" }] })
              }
            >
              + Add card
            </button>
          ) : null}
        </div>
      );

    case "list":
      return (
        <div className="space-y-2">
          <TextBlockEditor
            value={block.text ?? ""}
            onChange={(text) => onChange({ ...block, text })}
            variables={variables}
            rows={2}
            placeholder="Message above the list (optional)"
          />
          {block.items.map((item, index) => (
            <div
              key={index}
              className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5"
            >
              <div className="flex items-center gap-2">
                <input
                  value={item.title}
                  onChange={(event) => {
                    const items = [...block.items];
                    items[index] = { ...item, title: event.target.value };
                    onChange({ ...block, items });
                  }}
                  placeholder="Item title"
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label="Remove item"
                  onClick={() =>
                    onChange({
                      ...block,
                      items: block.items.filter((_, i) => i !== index),
                    })
                  }
                  className="shrink-0 rounded-md p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
                >
                  <IconTrash />
                </button>
              </div>
              <input
                value={item.description ?? ""}
                onChange={(event) => {
                  const items = [...block.items];
                  items[index] = { ...item, description: event.target.value };
                  onChange({ ...block, items });
                }}
                placeholder="Description (optional)"
                className={inputClass}
              />
              <input
                value={item.value ?? ""}
                onChange={(event) => {
                  const items = [...block.items];
                  items[index] = { ...item, value: event.target.value };
                  onChange({ ...block, items });
                }}
                placeholder="Sends this text when clicked (optional)"
                className={inputClass}
              />
            </div>
          ))}
          {block.items.length < 10 ? (
            <button
              type="button"
              className={smallButtonClass}
              onClick={() =>
                onChange({ ...block, items: [...block.items, { title: "" }] })
              }
            >
              + Add item
            </button>
          ) : null}
        </div>
      );

    case "product_card":
      return (
        <div className="space-y-2">
          <input
            value={block.name}
            onChange={(event) => onChange({ ...block, name: event.target.value })}
            placeholder="Product name"
            className={inputClass}
          />
          <textarea
            value={block.description ?? ""}
            onChange={(event) =>
              onChange({ ...block, description: event.target.value })
            }
            placeholder="Description (optional)"
            rows={2}
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Price (EUR)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={block.price}
                onChange={(event) =>
                  onChange({ ...block, price: Number(event.target.value) || 0 })
                }
                className={inputClass}
              />
            </Field>
            <Field label="Buy button">
              <input
                value={block.buyLabel ?? ""}
                onChange={(event) =>
                  onChange({ ...block, buyLabel: event.target.value })
                }
                placeholder="Buy now"
                className={inputClass}
              />
            </Field>
          </div>
          <input
            value={block.imageUrl ?? ""}
            onChange={(event) =>
              onChange({ ...block, imageUrl: event.target.value })
            }
            placeholder="Image URL (https://…)"
            className={inputClass}
          />
          <input
            value={block.url ?? ""}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="Checkout URL (https://…)"
            className={inputClass}
          />
        </div>
      );

    case "map":
      return (
        <div className="space-y-2">
          <input
            value={block.address ?? ""}
            onChange={(event) =>
              onChange({ ...block, address: event.target.value })
            }
            placeholder="Address"
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Latitude">
              <input
                type="number"
                value={block.latitude ?? ""}
                onChange={(event) =>
                  onChange({
                    ...block,
                    latitude: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  })
                }
                className={inputClass}
              />
            </Field>
            <Field label="Longitude">
              <input
                type="number"
                value={block.longitude ?? ""}
                onChange={(event) =>
                  onChange({
                    ...block,
                    longitude: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  })
                }
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Zoom (1–19)">
            <input
              type="number"
              min={1}
              max={19}
              value={block.zoom ?? 14}
              onChange={(event) =>
                onChange({ ...block, zoom: Number(event.target.value) || 14 })
              }
              className={inputClass}
            />
          </Field>
        </div>
      );

    case "embed":
      return (
        <div className="space-y-2">
          <input
            value={block.url ?? ""}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
            placeholder="Embed URL (https://…) — leave empty to use HTML"
            className={inputClass}
          />
          <textarea
            value={block.html ?? ""}
            onChange={(event) =>
              onChange({ ...block, html: event.target.value })
            }
            placeholder="Custom HTML (only when no URL is set)"
            rows={4}
            className={`${inputClass} font-mono text-xs`}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Height (px)">
              <input
                type="number"
                min={120}
                max={1000}
                value={block.height ?? 320}
                onChange={(event) =>
                  onChange({ ...block, height: Number(event.target.value) || 320 })
                }
                className={inputClass}
              />
            </Field>
            <Field label="Title">
              <input
                value={block.title ?? ""}
                onChange={(event) =>
                  onChange({ ...block, title: event.target.value })
                }
                placeholder="Embedded content"
                className={inputClass}
              />
            </Field>
          </div>
        </div>
      );

    case "typing_delay":
      return (
        <Field label="Pause before the next block (ms)">
          <input
            type="number"
            min={0}
            max={15000}
            step={100}
            value={block.delayMs}
            onChange={(event) =>
              onChange({ ...block, delayMs: Number(event.target.value) || 0 })
            }
            className={inputClass}
          />
        </Field>
      );

    default:
      return null;
  }
}

function blockSummary(block: WorkflowBlock): string {
  switch (block.type) {
    case "text":
      return block.text.slice(0, 70) || "Empty text";
    case "buttons":
      return `${block.buttons.length} button${block.buttons.length === 1 ? "" : "s"}`;
    case "quick_replies":
      return `${block.replies.length} repl${block.replies.length === 1 ? "y" : "ies"}`;
    case "card":
      return block.card.title || "Card";
    case "carousel":
      return `${block.cards.length} cards`;
    case "list":
      return `${block.items.length} items`;
    case "product_card":
      return block.name || "Product";
    case "map":
      return block.address || "Map";
    case "embed":
      return block.url || "Custom HTML";
    case "typing_delay":
      return `${block.delayMs} ms`;
    case "image":
    case "gif":
    case "video":
    case "audio":
    case "file":
    case "link":
      return block.url || "No URL";
    default:
      return "";
  }
}

export function BlockEditor({
  blocks,
  onChange,
  variables,
  workflows,
}: {
  blocks: WorkflowBlock[];
  onChange: (blocks: WorkflowBlock[]) => void;
  variables: string[];
  workflows: WorkflowSibling[];
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function move(from: number, to: number) {
    if (to < 0 || to >= blocks.length || from === to) return;
    const next = [...blocks];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-600">
          {blocks.length} block{blocks.length === 1 ? "" : "s"}
        </span>
        <select
          value=""
          onChange={(event) => {
            const type = event.target.value as WorkflowBlockType;
            if (type) onChange([...blocks, createBlock(type)]);
            event.currentTarget.value = "";
          }}
          aria-label="Add block"
          className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 shadow-sm outline-none focus:border-brand-500"
        >
          <option value="">+ Add block…</option>
          {BLOCK_ORDER.map((type) => (
            <option key={type} value={type}>
              {BLOCK_LABELS[type]}
            </option>
          ))}
        </select>
      </div>

      {blocks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-4 text-center text-xs text-zinc-500">
          Add a text block, a card, buttons or media.
        </p>
      ) : null}

      <ul className="space-y-2">
        {blocks.map((block, index) => (
          <li
            key={index}
            draggable
            onDragStart={() => setDragIndex(index)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (dragIndex !== null) move(dragIndex, index);
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
            className={`rounded-xl border bg-white shadow-sm transition ${
              dragIndex === index
                ? "border-brand-400 ring-2 ring-brand-500/20"
                : "border-zinc-200"
            }`}
          >
            <div className="flex items-center gap-2 border-b border-zinc-100 px-2.5 py-1.5">
              <span
                className="cursor-grab select-none px-1 text-zinc-400"
                title="Drag to reorder"
                aria-hidden="true"
              >
                ⋮⋮
              </span>
              <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                {BLOCK_LABELS[block.type]}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
                {blockSummary(block)}
              </span>
              <button
                type="button"
                aria-label="Move block up"
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
                className="rounded px-1 text-xs text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="Move block down"
                disabled={index === blocks.length - 1}
                onClick={() => move(index, index + 1)}
                className="rounded px-1 text-xs text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-30"
              >
                ↓
              </button>
              <button
                type="button"
                aria-label="Delete block"
                onClick={() => onChange(blocks.filter((_, i) => i !== index))}
                className="rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <IconTrash />
              </button>
            </div>

            <div className="p-2.5">
              <BlockBody
                block={block}
                variables={variables}
                workflows={workflows}
                onChange={(next) =>
                  onChange(blocks.map((entry, i) => (i === index ? next : entry)))
                }
              />
            </div>
          </li>
        ))}
      </ul>

      <div>
        <span className={labelClass}>Live preview</span>
        <div className="rounded-xl border border-zinc-200 bg-[#f4f5f8] p-3">
          <div className="rounded-2xl rounded-tl-sm bg-white px-3 py-2.5 shadow-sm ring-1 ring-zinc-200/70">
            <RichMessage
              blocks={blocks}
              accent="#6366f1"
              onSendReply={() => {}}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
