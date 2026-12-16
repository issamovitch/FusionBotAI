"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { FontPicker } from "@/components/chatbots/font-picker";
import { Modal } from "@/components/ui/modal";
import {
  IconCheck,
  IconCode,
  IconRefresh,
  IconUpload,
  IconX,
} from "@/components/ui/icons";
import type { ChatbotRow } from "@/lib/chatbots";
import { toastSuccess } from "@/lib/toast";
import {
  CUSTOM_CSS_MAX_BYTES,
  DEFAULT_WIDGET_THEME,
  LAUNCHER_POSITION_OPTIONS,
  WIDGET_CLASS_NAMES,
  WIDGET_CORNER_OPTIONS,
  WIDGET_MODE_OPTIONS,
  WIDGET_SIZE_OPTIONS,
  customCssBytes,
  type WidgetTheme,
} from "@/lib/widget-theme";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

const labelClass = "mb-1.5 block text-sm font-medium text-zinc-700";

const COLOR_PRESETS = [
  "#6366f1",
  "#2563eb",
  "#0ea5e9",
  "#059669",
  "#16a34a",
  "#d97706",
  "#dc2626",
  "#db2777",
  "#7c3aed",
  "#18181b",
] as const;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

type StyleForm = {
  name: string;
  /** "" uses the default logo; a data URL is a fresh upload. */
  avatarUrl: string;
  /** "" uses the bot avatar (or default logo) on the launcher. */
  launcherIconUrl: string;
  theme: WidgetTheme;
};

function toStyleForm(chatbot: ChatbotRow): StyleForm {
  return {
    name: chatbot.name,
    avatarUrl: chatbot.avatarUrl ?? "",
    launcherIconUrl: chatbot.theme.launcherIconUrl ?? "",
    theme: { ...chatbot.theme },
  };
}

function stylePayload(source: StyleForm): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: source.name.trim(),
    theme: {
      color: source.theme.color,
      mode: source.theme.mode,
      font: source.theme.font,
      subtitle: source.theme.subtitle,
      launcherPosition: source.theme.launcherPosition,
      corners: source.theme.corners,
      size: source.theme.size,
      customCss: source.theme.customCss,
    },
  };
  // omit = keep the saved image, null = remove, data URL = replace.
  if (source.avatarUrl === "") payload.avatarUrl = null;
  else if (source.avatarUrl.startsWith("data:")) {
    payload.avatarUrl = source.avatarUrl;
  }
  if (source.launcherIconUrl === "") payload.launcherIconUrl = null;
  else if (source.launcherIconUrl.startsWith("data:")) {
    payload.launcherIconUrl = source.launcherIconUrl;
  }
  return payload;
}

function ChoiceGroup<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg border border-zinc-300 bg-zinc-50 p-1 shadow-sm">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              active
                ? "bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-200"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function StylePanel({
  chatbot,
  onSaved,
}: {
  chatbot: ChatbotRow;
  onSaved: (chatbot: ChatbotRow) => void;
}) {
  const [form, setForm] = useState<StyleForm>(() => toStyleForm(chatbot));
  const [colorText, setColorText] = useState(chatbot.theme.color);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  // Bumped on every ready announcement so a reloaded iframe gets the form again.
  const [previewSync, setPreviewSync] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const cssBytes = customCssBytes(form.theme.customCss);
  const cssOver = cssBytes > CUSTOM_CSS_MAX_BYTES;
  const sizeOption =
    WIDGET_SIZE_OPTIONS.find((option) => option.value === form.theme.size) ??
    WIDGET_SIZE_OPTIONS[1];
  const frameWidth = sizeOption.width;
  const frameHeight = sizeOption.height;
  const rounded = form.theme.corners === "rounded";
  const previewTheme = useMemo<WidgetTheme>(
    () => ({
      ...form.theme,
      launcherIconUrl: form.launcherIconUrl || null,
    }),
    [form.theme, form.launcherIconUrl],
  );

  const previewSrc = `/chatbot/${encodeURIComponent(chatbot.publicId)}?preview=1`;

  // The preview iframe announces itself once mounted; posts before that are lost.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: unknown } | null;
      if (data?.type === "fusionbot:preview-ready") {
        setPreviewReady(true);
        setPreviewSync((count) => count + 1);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Send the unsaved form values straight into the preview iframe.
  useEffect(() => {
    if (!previewReady) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      {
        type: "fusionbot:preview-theme",
        theme: previewTheme,
        name: form.name,
        avatarUrl: form.avatarUrl || null,
      },
      window.location.origin,
    );
  }, [previewReady, previewSync, previewTheme, form.name, form.avatarUrl]);

  function updateTheme(patch: Partial<WidgetTheme>) {
    setForm((current) => ({
      ...current,
      theme: { ...current.theme, ...patch },
    }));
  }

  function onAvatarChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG, JPG, WEBP, GIF or SVG).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("The avatar must be smaller than 2 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      if (!result.startsWith("data:image/")) {
        setError("Could not read that image.");
        return;
      }
      setForm((current) => ({ ...current, avatarUrl: result }));
    };
    reader.onerror = () => setError("Could not read that image.");
    reader.readAsDataURL(file);
  }

  function onLauncherIconChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG, JPG, WEBP, GIF or SVG).");
      return;
    }
    if (file.size > 1024 * 1024) {
      setError("The launcher icon must be smaller than 1 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      if (!result.startsWith("data:image/")) {
        setError("Could not read that image.");
        return;
      }
      setForm((current) => ({ ...current, launcherIconUrl: result }));
    };
    reader.onerror = () => setError("Could not read that image.");
    reader.readAsDataURL(file);
  }

  async function resetToDefaults() {
    if (resetting) return;
    const previous = form;
    const nextForm: StyleForm = {
      ...form,
      // Name and avatar are identity, not style: keep both.
      name: form.name.trim() || chatbot.name,
      launcherIconUrl: "",
      theme: { ...DEFAULT_WIDGET_THEME },
    };

    setError(null);
    setForm(nextForm);
    setColorText(DEFAULT_WIDGET_THEME.color);
    setAdvancedOpen(false);
    setResetting(true);

    try {
      const response = await fetch(`/api/chatbots/${chatbot.id}/style`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stylePayload(nextForm)),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        chatbot?: ChatbotRow;
      };

      if (!response.ok || !data.chatbot) {
        setForm(previous);
        setColorText(previous.theme.color);
        setResetOpen(false);
        setError(data.error || "Could not reset the style.");
        return;
      }

      const next = data.chatbot;
      onSaved(next);
      setForm(toStyleForm(next));
      setColorText(next.theme.color);
      setResetOpen(false);
      toastSuccess("Style reset to default.");
    } catch {
      setForm(previous);
      setColorText(previous.theme.color);
      setResetOpen(false);
      setError("Network error. Please try again.");
    } finally {
      setResetting(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const name = form.name.trim();
    if (!name) {
      setError("Chatbot name is required.");
      return;
    }
    if (cssOver) {
      setError("Custom CSS must be 20 KB or smaller.");
      setAdvancedOpen(true);
      return;
    }

    setSaving(true);
    try {
      const payload = stylePayload(form);

      const response = await fetch(`/api/chatbots/${chatbot.id}/style`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        chatbot?: ChatbotRow;
      };

      if (!response.ok || !data.chatbot) {
        setError(data.error || "Could not save the style.");
        return;
      }

      const next = data.chatbot;
      onSaved(next);
      setForm(toStyleForm(next));
      setColorText(next.theme.color);
      toastSuccess("Style saved.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const launcherPreviewIcon =
    form.launcherIconUrl || form.avatarUrl || "/fusionbot-logo.svg";

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <p className="text-sm font-semibold text-zinc-900">Widget style</p>
          <p className="text-xs text-zinc-500">
            Changes update the live preview. Save to apply them to the live
            widget.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setResetOpen(true)}
          disabled={saving || resetting}
          className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 shadow-sm transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <IconRefresh />
          Reset to default style
        </button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_460px] 2xl:grid-cols-[minmax(0,1fr)_500px]">
        <div className="min-w-0 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Bot name</span>
            <input
              type="text"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
              required
              maxLength={80}
              className={inputClass}
            />
          </label>

          <label className="block">
            <span className={labelClass}>Header subtitle</span>
            <input
              type="text"
              value={form.theme.subtitle}
              onChange={(event) => updateTheme({ subtitle: event.target.value })}
              maxLength={80}
              placeholder="Online"
              className={inputClass}
            />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className={labelClass}>Brand color</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.theme.color}
                onChange={(event) => {
                  const next = event.target.value.toLowerCase();
                  setColorText(next);
                  updateTheme({ color: next });
                }}
                aria-label="Pick brand color"
                className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-zinc-300 bg-white p-1 shadow-sm"
              />
              <input
                type="text"
                value={colorText}
                onChange={(event) => {
                  const next = event.target.value;
                  setColorText(next);
                  if (HEX_COLOR.test(next.trim())) {
                    updateTheme({ color: next.trim().toLowerCase() });
                  }
                }}
                onBlur={() => setColorText(form.theme.color)}
                maxLength={7}
                spellCheck={false}
                aria-label="Brand color hex code"
                className={`${inputClass} font-mono uppercase`}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => {
                    setColorText(color);
                    updateTheme({ color });
                  }}
                  title={color}
                  aria-label={`Use color ${color}`}
                  className={`h-6 w-6 rounded-full border-2 shadow-sm transition ${
                    form.theme.color === color
                      ? "border-zinc-900"
                      : "border-white ring-1 ring-zinc-300 hover:scale-110"
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              Used for the header, visitor bubbles, buttons, send button and
              launcher.
            </p>
          </div>

          <div>
            <span className={labelClass}>Font</span>
            <FontPicker
              value={form.theme.font}
              onChange={(font) => updateTheme({ font })}
            />
            <p className="mt-1.5 text-xs text-zinc-500">
              Self-hosted fonts — only the selected one loads in the widget.
            </p>
            <span className={`${labelClass} mt-3`}>Mode</span>
            <ChoiceGroup
              value={form.theme.mode}
              options={WIDGET_MODE_OPTIONS}
              onChange={(value) => updateTheme({ mode: value })}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <span className={labelClass}>Corners</span>
            <ChoiceGroup
              value={form.theme.corners}
              options={WIDGET_CORNER_OPTIONS}
              onChange={(value) => updateTheme({ corners: value })}
            />
          </div>
          <div>
            <span className={labelClass}>Widget size</span>
            <ChoiceGroup
              value={form.theme.size}
              options={WIDGET_SIZE_OPTIONS}
              onChange={(value) => updateTheme({ size: value })}
            />
          </div>
          <div>
            <span className={labelClass}>Launcher position</span>
            <ChoiceGroup
              value={form.theme.launcherPosition}
              options={LAUNCHER_POSITION_OPTIONS}
              onChange={(value) => updateTheme({ launcherPosition: value })}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className={labelClass}>Avatar</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-zinc-300">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={form.avatarUrl || "/fusionbot-logo.svg"}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </span>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50">
                <IconUpload />
                {form.avatarUrl ? "Change avatar" : "Upload avatar"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="sr-only"
                  onChange={onAvatarChange}
                />
              </label>
              {form.avatarUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    setForm((current) => ({ ...current, avatarUrl: "" }))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold text-zinc-600 shadow-sm transition hover:bg-zinc-50"
                >
                  <IconX />
                  Remove
                </button>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              PNG, JPG, WEBP, GIF or SVG up to 2 MB.
            </p>
          </div>

          <div>
            <span className={labelClass}>Launcher icon</span>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden bg-zinc-100 ring-1 ring-zinc-300 ${
                  rounded ? "rounded-full" : "rounded-xl"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={launcherPreviewIcon}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </span>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50">
                <IconUpload />
                {form.launcherIconUrl ? "Change icon" : "Upload icon"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="sr-only"
                  onChange={onLauncherIconChange}
                />
              </label>
              {form.launcherIconUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      launcherIconUrl: "",
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold text-zinc-600 shadow-sm transition hover:bg-zinc-50"
                >
                  <IconX />
                  Remove
                </button>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              PNG, JPG, WEBP, GIF or SVG up to 1 MB. Uses the avatar when empty.
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
          <button
            type="button"
            onClick={() => setAdvancedOpen((open) => !open)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-zinc-800 transition hover:bg-zinc-100"
          >
            <span className="inline-flex items-center gap-2">
              <IconCode />
              Advanced
              {form.theme.customCss.trim() ? (
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                  Custom CSS
                </span>
              ) : null}
            </span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className={`shrink-0 text-zinc-500 transition-transform ${
                advancedOpen ? "rotate-180" : ""
              }`}
            >
              <path
                d="m6 9.5 6 6 6-6"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {advancedOpen && (
            <div className="border-t border-zinc-200 bg-white p-4">
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_210px]">
                <div className="min-w-0">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="fb-custom-css"
                      className={`${labelClass} mb-0`}
                    >
                      Custom CSS
                    </label>
                    <span
                      className={`text-xs ${
                        cssOver
                          ? "font-semibold text-red-600"
                          : "text-zinc-500"
                      }`}
                    >
                      {(cssBytes / 1024).toFixed(1)} KB / 20 KB
                    </span>
                  </div>
                  <textarea
                    id="fb-custom-css"
                    value={form.theme.customCss}
                    onChange={(event) =>
                      updateTheme({ customCss: event.target.value })
                    }
                    rows={14}
                    spellCheck={false}
                    placeholder={
                      ".fb-header {\n  background: linear-gradient(90deg, #111827, #4f46e5);\n}\n.fb-bubble-bot {\n  border-radius: 6px;\n}"
                    }
                    className={`w-full resize-y rounded-lg border bg-zinc-950 px-3.5 py-3 font-mono text-xs leading-5 text-zinc-100 shadow-sm outline-none transition placeholder:text-zinc-600 focus:ring-4 ${
                      cssOver
                        ? "border-red-400 focus:ring-red-500/15"
                        : "border-zinc-700 focus:border-brand-500 focus:ring-brand-500/15"
                    }`}
                  />
                  <p className="mt-1.5 text-xs text-zinc-500">
                    Saved per bot and injected inside the widget iframe after the
                    theme styles, so it can override any rule. Max 20 KB. HTML,
                    scripts, <code>&lt;style&gt;</code> tags and external{" "}
                    <code>@import</code> rules are stripped automatically.
                  </p>
                  {cssOver ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-red-600"
                    >
                      Custom CSS is over the 20 KB limit. Shorten it to save.
                    </p>
                  ) : null}
                </div>

                <div>
                  <p className={`${labelClass} mb-0`}>Classes you can style</p>
                  <ul className="mt-2 max-h-[360px] space-y-1.5 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
                    {WIDGET_CLASS_NAMES.map((item) => (
                      <li key={item.name}>
                        <code className="font-mono text-[11px] font-semibold text-zinc-800">
                          .{item.name}
                        </code>
                        <p className="text-[11px] leading-4 text-zinc-500">
                          {item.description}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-[11px] text-zinc-500">
                    Class names are stable and never renamed.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-4">
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            disabled={saving || resetting}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <IconRefresh />
            Reset to default style
          </button>
          <button
            type="submit"
            disabled={saving || cssOver}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            <IconCheck />
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      <div className="h-fit min-w-0 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Live preview</h2>
          <p className="text-xs text-zinc-500">
            Updates as you edit. Save to apply it to the live widget.
          </p>
        </div>

        <div className="relative flex min-h-[560px] items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-100 bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] p-3 pb-20 [background-size:16px_16px]">
          <div
            className="overflow-hidden border border-zinc-300 bg-white shadow-xl"
            style={{
              width: `${frameWidth}px`,
              maxWidth: "100%",
              height: `${frameHeight}px`,
              borderRadius: rounded ? "18px" : "0px",
            }}
          >
            <iframe
              ref={iframeRef}
              src={previewSrc}
              title="Widget preview"
              className="h-full w-full border-0"
            />
          </div>

          <div
            aria-hidden="true"
            className={`absolute bottom-4 flex h-14 w-14 items-center justify-center overflow-hidden shadow-xl ${
              form.theme.launcherPosition === "left" ? "left-4" : "right-4"
            }`}
            style={{
              backgroundColor: form.theme.color,
              borderRadius: rounded ? "999px" : "12px",
              boxShadow: "0 14px 30px -10px rgba(15,23,42,0.45)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={launcherPreviewIcon}
              alt=""
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </div>
      </div>

      {resetOpen ? (
        <Modal
          onClose={() => {
            if (!resetting) setResetOpen(false);
          }}
          labelledBy="reset-style-title"
          widthClass="max-w-md"
        >
          <div className="p-5">
            <h2
              id="reset-style-title"
              className="text-base font-semibold text-zinc-900"
            >
              Reset to default style?
            </h2>
            <p className="mt-2 text-sm text-zinc-600">
              This resets all theme settings and removes your custom CSS
            </p>
            <p className="mt-1 text-sm text-zinc-500">
              Your bot name and avatar are kept.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                disabled={resetting}
                className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void resetToDefaults()}
                disabled={resetting}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <IconRefresh />
                {resetting ? "Resetting…" : "Reset to default style"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </form>
  );
}
