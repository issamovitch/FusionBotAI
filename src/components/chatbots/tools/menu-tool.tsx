"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
  Toggle,
} from "@/components/flows/ui";
import {
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUser,
} from "@/components/ui/icons";
import {
  MAX_MENU_ITEMS,
  MENU_LABELS,
  normalizeMenuConfig,
  type BotMenuConfig,
  type BotMenuItem,
  type BotMenuItemAction,
} from "@/lib/menu-config";
import { toastSuccess } from "@/lib/toast";

type FlowOption = {
  id: string;
  name: string;
  active: boolean;
};

const BUILT_INS: Array<{
  key: keyof Pick<BotMenuConfig, "restart" | "clear" | "handoff">;
  description: string;
}> = [
  {
    key: "restart",
    description:
      "Deletes the conversation history and starts again from the welcome message.",
  },
  {
    key: "clear",
    description:
      "Removes earlier messages but keeps the conversation and handoff state.",
  },
  {
    key: "handoff",
    description:
      "Pauses the bot and marks the conversation for handoff to a human.",
  },
];

function newItemId(): string {
  try {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function snapshot(menu: BotMenuConfig): string {
  return JSON.stringify({
    restart: menu.restart,
    clear: menu.clear,
    handoff: menu.handoff,
    items: menu.items.map((item) => ({
      id: item.id,
      label: item.label.trim(),
      action: item.action,
      url: item.action === "url" ? (item.url ?? "").trim() : undefined,
      flowId: item.action === "flow" ? (item.flowId ?? "").trim() : undefined,
      flowName: item.action === "flow" ? item.flowName : undefined,
    })),
  });
}

export function MenuTool({
  botId,
  initialMenu,
  onSaved,
}: {
  botId: string;
  initialMenu: BotMenuConfig;
  onSaved?: (menu: BotMenuConfig) => void;
}) {
  const [menu, setMenu] = useState<BotMenuConfig>(() =>
    normalizeMenuConfig(initialMenu),
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    snapshot(normalizeMenuConfig(initialMenu)),
  );
  const [flows, setFlows] = useState<FlowOption[]>([]);
  const [flowsLoading, setFlowsLoading] = useState(true);
  const [flowsError, setFlowsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const dirty = useMemo(() => snapshot(menu) !== savedSnapshot, [
    menu,
    savedSnapshot,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/flows`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          flows?: FlowOption[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error || "Could not load flows.");
        }
        return data.flows ?? [];
      })
      .then((rows) => {
        if (cancelled) return;
        setFlows(
          rows.map((flow) => ({
            id: flow.id,
            name: flow.name,
            active: flow.active,
          })),
        );
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setFlowsError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load flows.",
        );
      })
      .finally(() => {
        if (!cancelled) setFlowsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId]);

  function updateBuiltIn(
    key: keyof Pick<BotMenuConfig, "restart" | "clear" | "handoff">,
  ) {
    setMenu((current) => ({ ...current, [key]: !current[key] }));
    setError(null);
  }

  function addItem() {
    if (menu.items.length >= MAX_MENU_ITEMS) return;
    setMenu((current) => ({
      ...current,
      items: [
        ...current.items,
        {
          id: newItemId(),
          label: "",
          action: "url",
          url: "",
        },
      ],
    }));
    setError(null);
  }

  function updateItem(id: string, patch: Partial<BotMenuItem>) {
    setMenu((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
    setError(null);
  }

  function changeAction(item: BotMenuItem, action: BotMenuItemAction) {
    if (action === "url") {
      updateItem(item.id, { action, url: item.url ?? "" });
      return;
    }
    const flow = flows.find((entry) => entry.id === item.flowId);
    updateItem(item.id, {
      action,
      flowId: item.flowId ?? "",
      flowName: flow?.name ?? item.flowName,
    });
  }

  function removeItem(id: string) {
    setMenu((current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== id),
    }));
    setError(null);
  }

  function moveItem(from: number, to: number) {
    setMenu((current) => {
      if (
        from === to ||
        from < 0 ||
        to < 0 ||
        from >= current.items.length ||
        to >= current.items.length
      ) {
        return current;
      }
      const items = current.items.slice();
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      return { ...current, items };
    });
    setError(null);
  }

  function onDragStart(event: DragEvent<HTMLButtonElement>, index: number) {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = "move";
    try {
      event.dataTransfer.setData("text/plain", String(index));
    } catch {
      /* some browsers restrict dataTransfer writes */
    }
  }

  function onDragOver(event: DragEvent<HTMLLIElement>) {
    if (dragIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function onDrop(event: DragEvent<HTMLLIElement>, index: number) {
    event.preventDefault();
    let from = dragIndex;
    if (from === null) {
      const raw = event.dataTransfer.getData("text/plain");
      const parsed = Number(raw);
      if (Number.isInteger(parsed)) from = parsed;
    }
    if (from !== null) moveItem(from, index);
    setDragIndex(null);
  }

  async function save() {
    if (saving) return;
    setError(null);

    if (menu.items.length > MAX_MENU_ITEMS) {
      setError(`You can add up to ${MAX_MENU_ITEMS} custom items.`);
      return;
    }

    for (let index = 0; index < menu.items.length; index += 1) {
      const item = menu.items[index];
      const label = item.label.trim();
      if (!label) {
        setError(`Enter a label for custom item ${index + 1}.`);
        return;
      }
      if (item.action === "url") {
        const url = (item.url ?? "").trim();
        if (!url) {
          setError(`Enter a link for “${label}”.`);
          return;
        }
        if (!isHttpUrl(url)) {
          setError(`The link for “${label}” must start with http:// or https://.`);
          return;
        }
      } else if (!(item.flowId ?? "").trim()) {
        setError(`Choose a flow for “${label}”.`);
        return;
      }
    }

    const payload = {
      restart: menu.restart,
      clear: menu.clear,
      handoff: menu.handoff,
      items: menu.items.map((item) => {
        const label = item.label.trim();
        if (item.action === "flow") {
          const flow = flows.find((entry) => entry.id === item.flowId);
          return {
            id: item.id,
            label,
            action: "flow" as const,
            flowId: (item.flowId ?? "").trim(),
            flowName: flow?.name ?? item.flowName,
          };
        }
        return {
          id: item.id,
          label,
          action: "url" as const,
          url: (item.url ?? "").trim(),
        };
      }),
    };

    setSaving(true);
    try {
      const response = await fetch(`/api/chatbots/${botId}/tools/menu`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        menu?: BotMenuConfig;
        error?: string;
      };
      if (!response.ok || !data.menu) {
        throw new Error(data.error || "Could not save the menu.");
      }
      const saved = normalizeMenuConfig(data.menu);
      setMenu(saved);
      setSavedSnapshot(snapshot(saved));
      onSaved?.(saved);
      toastSuccess("Chatbot menu saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the menu.",
      );
    } finally {
      setSaving(false);
    }
  }

  const atLimit = menu.items.length >= MAX_MENU_ITEMS;

  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-xl border border-zinc-200">
        <div className="border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-zinc-800">
            Built-in actions
          </h3>
        </div>
        <ul className="divide-y divide-zinc-200">
          {BUILT_INS.map((entry) => (
            <li
              key={entry.key}
              className="flex items-start justify-between gap-4 px-4 py-3"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-zinc-500 ring-1 ring-zinc-200">
                  {entry.key === "restart" ? (
                    <IconRefresh />
                  ) : entry.key === "clear" ? (
                    <IconTrash />
                  ) : (
                    <IconUser />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-800">
                    {MENU_LABELS[entry.key]}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
                    {entry.description}
                  </p>
                </div>
              </div>
              <Toggle
                checked={menu[entry.key]}
                onChange={() => updateBuiltIn(entry.key)}
                label={MENU_LABELS[entry.key]}
                disabled={saving}
              />
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-800">Custom items</h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Open a link or run a flow. Drag items to reorder them in the
              menu.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">
              {menu.items.length} / {MAX_MENU_ITEMS}
            </span>
            <button
              type="button"
              onClick={addItem}
              disabled={atLimit || saving}
              className={smallButtonClass}
            >
              <IconPlus />
              Add item
            </button>
          </div>
        </div>

        {flowsError ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {flowsError} Flow menu items can still be edited, but choose a flow
            again when saving.
          </p>
        ) : null}

        {menu.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500">
            No custom items yet. Add one to show it below the built-in actions.
          </p>
        ) : (
          <ul className="space-y-2">
            {menu.items.map((item, index) => {
              const flowKnown = flows.some(
                (flow) => flow.id === item.flowId,
              );
              return (
                <li
                  key={item.id}
                  onDragOver={onDragOver}
                  onDrop={(event) => onDrop(event, index)}
                  className={`rounded-xl border bg-zinc-50/40 p-3 transition ${
                    dragIndex === index
                      ? "border-brand-400 opacity-60"
                      : "border-zinc-200"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex shrink-0 flex-col items-center gap-1 pt-1">
                      <button
                        type="button"
                        draggable
                        onDragStart={(event) => onDragStart(event, index)}
                        onDragEnd={() => setDragIndex(null)}
                        aria-label={`Drag item ${index + 1} to reorder`}
                        title="Drag to reorder"
                        className="cursor-grab rounded px-1 text-zinc-400 transition hover:bg-zinc-200 hover:text-zinc-600 active:cursor-grabbing"
                      >
                        <svg
                          width="14"
                          height="16"
                          viewBox="0 0 14 16"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <circle cx="4" cy="4" r="1.4" />
                          <circle cx="10" cy="4" r="1.4" />
                          <circle cx="4" cy="8" r="1.4" />
                          <circle cx="10" cy="8" r="1.4" />
                          <circle cx="4" cy="12" r="1.4" />
                          <circle cx="10" cy="12" r="1.4" />
                        </svg>
                      </button>
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveItem(index, index - 1)}
                          disabled={index === 0 || saving}
                          aria-label={`Move item ${index + 1} up`}
                          className="rounded px-1 text-[10px] leading-4 text-zinc-500 transition hover:bg-zinc-200 disabled:opacity-30"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(index, index + 1)}
                          disabled={
                            index === menu.items.length - 1 || saving
                          }
                          aria-label={`Move item ${index + 1} down`}
                          className="rounded px-1 text-[10px] leading-4 text-zinc-500 transition hover:bg-zinc-200 disabled:opacity-30"
                        >
                          ▼
                        </button>
                      </div>
                    </div>

                    <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`menu-item-label-${item.id}`}
                          className={labelClass}
                        >
                          Label
                        </label>
                        <input
                          id={`menu-item-label-${item.id}`}
                          value={item.label}
                          onChange={(event) =>
                            updateItem(item.id, {
                              label: event.target.value.slice(0, 80),
                            })
                          }
                          placeholder="e.g. Pricing"
                          maxLength={80}
                          disabled={saving}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`menu-item-action-${item.id}`}
                          className={labelClass}
                        >
                          Action
                        </label>
                        <select
                          id={`menu-item-action-${item.id}`}
                          value={item.action}
                          onChange={(event) =>
                            changeAction(
                              item,
                              event.target.value as BotMenuItemAction,
                            )
                          }
                          disabled={saving}
                          className={inputClass}
                        >
                          <option value="url">Open URL</option>
                          <option value="flow">Run flow</option>
                        </select>
                      </div>

                      {item.action === "url" ? (
                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`menu-item-url-${item.id}`}
                            className={labelClass}
                          >
                            Link
                          </label>
                          <input
                            id={`menu-item-url-${item.id}`}
                            type="url"
                            value={item.url ?? ""}
                            onChange={(event) =>
                              updateItem(item.id, { url: event.target.value })
                            }
                            placeholder="https://example.com/pricing"
                            disabled={saving}
                            className={inputClass}
                          />
                        </div>
                      ) : (
                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`menu-item-flow-${item.id}`}
                            className={labelClass}
                          >
                            Flow
                          </label>
                          <select
                            id={`menu-item-flow-${item.id}`}
                            value={item.flowId ?? ""}
                            onChange={(event) => {
                              const flowId = event.target.value;
                              const flow = flows.find(
                                (entry) => entry.id === flowId,
                              );
                              updateItem(item.id, {
                                flowId,
                                flowName: flow?.name,
                              });
                            }}
                            disabled={saving || flowsLoading}
                            className={inputClass}
                          >
                            <option value="">
                              {flowsLoading
                                ? "Loading flows…"
                                : "Choose a flow…"}
                            </option>
                            {item.flowId && !flowKnown ? (
                              <option value={item.flowId}>
                                {item.flowName ||
                                  "Unavailable flow (choose another)"}
                              </option>
                            ) : null}
                            {flows.map((flow) => (
                              <option key={flow.id} value={flow.id}>
                                {flow.name}
                                {flow.active ? "" : " (inactive)"}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      disabled={saving}
                      aria-label={`Remove item ${index + 1}`}
                      className={`${deleteButtonClass} mt-6 shrink-0`}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-xs leading-relaxed text-zinc-500">
        Menu clicks appear in the conversation as the visitor&apos;s message,
        just like button clicks. The menu icon is hidden when no item is
        enabled.
      </p>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-400">
          {dirty ? "Unsaved changes" : "All changes saved"}
        </span>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className={primaryButtonClass}
        >
          {saving ? "Saving…" : "Save menu"}
        </button>
      </div>
    </div>
  );
}
