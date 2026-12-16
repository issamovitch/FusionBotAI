"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ContactsTable } from "@/components/chatbots/contacts-table";
import { ConnectionsPanel } from "@/components/chatbots/connections-panel";
import { FilesManager } from "@/components/chatbots/files-manager";
import { ShareDialog } from "@/components/chatbots/share-dialog";
import { StylePanel } from "@/components/chatbots/style-panel";
import { FlowsPanel } from "@/components/flows/flows-panel";
import { VariablesPanel } from "@/components/flows/variables-panel";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { FlagSelect } from "@/components/ui/flag-select";
import {
  IconArrowLeft,
  IconCheck,
  IconCode,
  IconSettings,
  IconShare,
  IconUpload,
  IconX,
} from "@/components/ui/icons";
import type { ChatbotRow, ChatbotStatus } from "@/lib/chatbots";
import type { ContactRow } from "@/lib/contacts";
import type { BotFile } from "@/lib/flows/files";
import type {
  FlowBuilderVariables,
  FlowDetailContext,
  FlowSummary,
} from "@/lib/flows/types";
import { useRealtime } from "@/lib/realtime/use-realtime";
import {
  AI_ACCESS_OPTIONS,
  aiAccessOption,
  type AiAccess,
} from "@/lib/ai/models";
import { toastSuccess } from "@/lib/toast";

const LANGUAGES = [
  { value: "en", label: "English", country: "us" },
  { value: "ar", label: "Arabic", country: "sa" },
  { value: "fr", label: "French", country: "fr" },
  { value: "es", label: "Spanish", country: "es" },
  { value: "de", label: "German", country: "de" },
  { value: "it", label: "Italian", country: "it" },
  { value: "pt", label: "Portuguese", country: "pt" },
  { value: "tr", label: "Turkish", country: "tr" },
  { value: "nl", label: "Dutch", country: "nl" },
  { value: "ru", label: "Russian", country: "ru" },
  { value: "zh", label: "Chinese", country: "cn" },
  { value: "ja", label: "Japanese", country: "jp" },
  { value: "hi", label: "Hindi", country: "in" },
] as const;

const ARABIC_DIALECTS = [
  { value: "sd", label: "Saudi", country: "sa" },
  { value: "msa", label: "Modern Standard", country: "arab" },
  { value: "eg", label: "Egyptian", country: "eg" },
  { value: "ae", label: "Emirati", country: "ae" },
  { value: "ma", label: "Moroccan", country: "ma" },
  { value: "dz", label: "Algerian", country: "dz" },
  { value: "tn", label: "Tunisian", country: "tn" },
  { value: "jo", label: "Jordanian", country: "jo" },
  { value: "lb", label: "Lebanese", country: "lb" },
  { value: "iq", label: "Iraqi", country: "iq" },
  { value: "kw", label: "Kuwaiti", country: "kw" },
  { value: "qa", label: "Qatari", country: "qa" },
  { value: "sy", label: "Syrian", country: "sy" },
  { value: "ps", label: "Palestinian", country: "ps" },
  { value: "om", label: "Omani", country: "om" },
  { value: "bh", label: "Bahraini", country: "bh" },
  { value: "sdn", label: "Sudanese", country: "sd" },
  { value: "ye", label: "Yemeni", country: "ye" },
  { value: "ly", label: "Libyan", country: "ly" },
] as const;

const TABS = [
  "Configurations",
  "Contacts",
  "Flows",
  "Variables",
  "Files",
  "Connections",
  "Style",
  "Tools",
  "Knowledge Base",
] as const;

const STATUS_LABELS: Record<ChatbotStatus, string> = {
  queued: "Queued",
  crawling: "Crawling",
  ready: "In Trial",
  failed: "Failed",
};

const STATUS_BADGES: Record<ChatbotStatus, string> = {
  queued: "bg-amber-100 text-amber-700 ring-amber-200",
  crawling: "bg-sky-100 text-sky-700 ring-sky-200",
  ready: "bg-violet-100 text-violet-700 ring-violet-200",
  failed: "bg-red-100 text-red-700 ring-red-200",
};

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

const labelClass = "mb-1.5 block text-sm font-medium text-zinc-700";

function RobotAvatar({ avatarUrl }: { avatarUrl: string | null }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-zinc-300">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatarUrl || "/fusionbot-logo.svg"}
        alt=""
        className="h-full w-full object-cover"
      />
    </span>
  );
}

function Stepper({
  label,
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  precision = 0,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
}) {
  function clamp(next: number) {
    const bounded = Math.max(min, max === undefined ? next : Math.min(max, next));
    return Number(bounded.toFixed(precision));
  }

  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <div className="flex items-center rounded-lg border border-zinc-300 bg-white shadow-sm">
        <button
          type="button"
          onClick={() => onChange(clamp(value - step))}
          aria-label={`Decrease ${label}`}
          className="px-3.5 py-2.5 text-base leading-none text-zinc-500 transition hover:bg-zinc-50 hover:text-zinc-900"
        >
          −
        </button>
        <span className="flex-1 text-center text-sm text-zinc-900">
          {value.toFixed(precision)}
        </span>
        <button
          type="button"
          onClick={() => onChange(clamp(value + step))}
          aria-label={`Increase ${label}`}
          className="px-3.5 py-2.5 text-base leading-none text-zinc-500 transition hover:bg-zinc-50 hover:text-zinc-900"
        >
          +
        </button>
      </div>
    </label>
  );
}

export function ChatbotView({
  chatbot,
  initialTab = "Configurations",
  contacts = [],
  files = [],
  initialFlows,
  initialFlow,
}: {
  chatbot: ChatbotRow;
  initialTab?: (typeof TABS)[number];
  contacts?: ContactRow[];
  files?: BotFile[];
  initialFlows?: FlowSummary[];
  initialFlow?: {
    flowId: string;
    context: FlowDetailContext;
    variables: FlowBuilderVariables;
  };
}) {
  const [bot, setBot] = useState(chatbot);
  const activeTab = initialTab;
  const [layout, setLayout] = useState<"tabs" | "menu">("tabs");
  const [builderDirty, setBuilderDirty] = useState(false);
  const [handoffCount, setHandoffCount] = useState(
    () => contacts.filter((contact) => contact.handoffAt).length,
  );
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(
          `/api/chatbots/${bot.id}/contacts?handoffCount=1`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => ({}))) as {
          handoffCount?: number;
        };
        if (!cancelled && response.ok && typeof data.handoffCount === "number") {
          setHandoffCount(data.handoffCount);
        }
      } catch {
        /* keep the current count */
      }
    }
    void load();
    return () => {
      cancelled = true;
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
    };
  }, [bot.id]);

  useRealtime({
    tokenUrl: `/api/realtime/token?botId=${encodeURIComponent(bot.id)}`,
    onEvent: (event) => {
      if (event.type !== "contacts") return;
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
      handoffTimer.current = setTimeout(() => {
        void fetch(`/api/chatbots/${bot.id}/contacts?handoffCount=1`, {
          cache: "no-store",
        })
          .then(async (response) => {
            const data = (await response.json().catch(() => ({}))) as {
              handoffCount?: number;
            };
            if (response.ok && typeof data.handoffCount === "number") {
              setHandoffCount(data.handoffCount);
            }
          })
          .catch(() => undefined);
      }, 400);
    },
  });
  const [dialog, setDialog] = useState<{
    type: "code" | "share";
    title: string;
    description: string;
    value: string;
    openHref?: string;
  } | null>(null);

  function openCode() {
    const origin = window.location.origin;
    setDialog({
      type: "code",
      title: "Embed this chatbot",
      description:
        "Paste this snippet before the closing </body> tag on every page where the widget should appear.",
      value: `<script src="${origin}/widget.js" data-bot="${bot.publicId}" async></script>`,
    });
  }

  function openShare() {
    const origin = window.location.origin;
    setDialog({
      type: "share",
      title: "Share this chatbot",
      description:
        "Anyone with this link can open the chatbot on a full-screen page.",
      value: `${origin}/chatbot/${bot.publicId}`,
      openHref: `/chatbot/${bot.publicId}`,
    });
  }

  function tabHref(tab: (typeof TABS)[number]) {
    const base = `/dashboard/chatbots/${bot.id}`;
    switch (tab) {
      case "Configurations":
        return base;
      case "Contacts":
        return `${base}/contacts`;
      case "Flows":
        return `${base}/flows`;
      case "Variables":
        return `${base}/variables`;
      case "Files":
        return `${base}/files`;
      case "Connections":
        return `${base}/connections`;
      case "Style":
        return `${base}/style`;
      case "Tools":
        return `${base}/tools`;
      case "Knowledge Base":
        return `${base}/knowledge-base`;
    }
  }

  function onTabClick(event: React.MouseEvent<HTMLAnchorElement>) {
    // Switching tabs unmounts the builder: never lose edits silently.
    if (
      builderDirty &&
      activeTab === "Flows" &&
      !window.confirm(
        "You have unsaved changes in the flow builder. Leave without saving them?",
      )
    ) {
      event.preventDefault();
      return;
    }
    setBuilderDirty(false);
  }

  const content =
    activeTab === "Configurations" ? (
      <ConfigurationsPanel chatbot={bot} onSaved={setBot} />
    ) : activeTab === "Contacts" ? (
      <ContactsTable
        chatbotId={bot.id}
        initialContacts={contacts}
      />
    ) : activeTab === "Flows" ? (
      <FlowsPanel
        botId={bot.id}
        initialFlows={initialFlows}
        initialBuilder={initialFlow}
        onBuilderDirty={setBuilderDirty}
      />
    ) : activeTab === "Variables" ? (
      <VariablesPanel botId={bot.id} />
    ) : activeTab === "Files" ? (
      <FilesManager botId={bot.id} initialFiles={files} />
    ) : activeTab === "Connections" ? (
      <ConnectionsPanel botId={bot.id} />
    ) : activeTab === "Style" ? (
      <StylePanel chatbot={bot} onSaved={setBot} />
    ) : (
      <EmptyPanel title={activeTab} />
    );

  return (
    <div className="fb-fade-up space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <RobotAvatar avatarUrl={bot.avatarUrl} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">
              Chatbot: {bot.name}
            </h1>
            <span
              className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_BADGES[bot.status]}`}
            >
              {STATUS_LABELS[bot.status]}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLayout(layout === "tabs" ? "menu" : "tabs")}
            title={
              layout === "tabs"
                ? "Switch to sidebar menu"
                : "Switch to tabs"
            }
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50"
          >
            <IconLayout mode={layout} />
            {layout === "tabs" ? "Menu" : "Tabs"}
          </button>
          <Link
            href="/dashboard/chatbots"
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 no-underline shadow-sm transition hover:bg-zinc-50"
          >
            <IconArrowLeft />
            Back
          </Link>
          <button
            type="button"
            onClick={openShare}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50"
          >
            <IconShare />
            Share
          </button>
          <button
            type="button"
            onClick={openCode}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            <IconCode />
            Code
          </button>
        </div>
      </div>

      {dialog && (
        <ShareDialog
          key={dialog.type}
          title={dialog.title}
          description={dialog.description}
          value={dialog.value}
          openHref={dialog.openHref}
          onClose={() => setDialog(null)}
        />
      )}

      {layout === "tabs" ? (
        <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-4 py-3 sm:px-5">
            {TABS.map((tab) => {
              const active = tab === activeTab;
              return (
                <a
                  key={tab}
                  href={tabHref(tab)}
                  onClick={onTabClick}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium no-underline transition ${
                    active
                      ? "bg-brand-600 text-white shadow-sm"
                      : "text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  {tab === "Contacts" ? (
                    <span className="inline-flex items-center gap-1.5">
                      {tab}
                      {handoffCount > 0 ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                            active
                              ? "bg-white/25 text-white"
                              : "bg-amber-100 text-amber-800 ring-1 ring-amber-200"
                          }`}
                          title={`${handoffCount} contact${
                            handoffCount === 1 ? "" : "s"
                          } need a human`}
                        >
                          {handoffCount}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    tab
                  )}
                </a>
              );
            })}
          </div>

          <div className="p-4 sm:p-6">{content}</div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm">
            <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
              {TABS.map((tab) => {
                const active = tab === activeTab;
                return (
                  <a
                    key={tab}
                    href={tabHref(tab)}
                    onClick={onTabClick}
                    aria-current={active ? "page" : undefined}
                    className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium no-underline transition lg:w-full ${
                      active
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-zinc-600 hover:bg-zinc-100"
                    }`}
                  >
                    {tab === "Contacts" ? (
                      <span className="flex items-center justify-between gap-2">
                        {tab}
                        {handoffCount > 0 ? (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                              active
                                ? "bg-white/25 text-white"
                                : "bg-amber-100 text-amber-800 ring-1 ring-amber-200"
                            }`}
                            title={`${handoffCount} contact${
                              handoffCount === 1 ? "" : "s"
                            } need a human`}
                          >
                            {handoffCount}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      tab
                    )}
                  </a>
                );
              })}
            </nav>
          </aside>

          <div className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6">
            {content}
          </div>
        </div>
      )}
    </div>
  );
}

function IconLayout({ mode }: { mode: "tabs" | "menu" }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {mode === "tabs" ? (
        <>
          <rect
            x="3.5"
            y="4.5"
            width="17"
            height="15"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M3.5 9.5h17"
            stroke="currentColor"
            strokeWidth="1.7"
          />
        </>
      ) : (
        <>
          <rect
            x="3.5"
            y="4.5"
            width="17"
            height="15"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M9.5 4.5v15"
            stroke="currentColor"
            strokeWidth="1.7"
          />
        </>
      )}
    </svg>
  );
}

type ConfigForm = {
  name: string;
  welcomeMessage: string;
  language: string;
  dialect: string;
  /** Free (included) or one of the own-key providers. */
  aiAccess: AiAccess;
  apiKey: string;
  instructions: string;
  fallbackMessage: string;
  temperature: number;
  maxOutputTokens: number;
  messageHistoryLength: number;
  avatarUrl: string;
};

const DEFAULT_INSTRUCTIONS = "<p>You are a helpful Assistant.</p>";

function toForm(chatbot: ChatbotRow): ConfigForm {
  return {
    name: chatbot.name,
    welcomeMessage: chatbot.welcomeMessage,
    language: chatbot.language,
    dialect: chatbot.dialect ?? "",
    aiAccess: chatbot.aiAccess,
    apiKey: "",
    instructions: chatbot.instructions ?? DEFAULT_INSTRUCTIONS,
    fallbackMessage: chatbot.fallbackMessage,
    temperature: chatbot.temperature,
    maxOutputTokens: chatbot.maxOutputTokens,
    messageHistoryLength: chatbot.messageHistoryLength,
    avatarUrl: chatbot.avatarUrl ?? "",
  };
}

function ConfigurationsPanel({
  chatbot,
  onSaved,
}: {
  chatbot: ChatbotRow;
  onSaved: (chatbot: ChatbotRow) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ConfigForm>(() => toForm(chatbot));
  const [editorKey, setEditorKey] = useState(0);
  const [logoName, setLogoName] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isArabic = form.language === "ar";
  const accessOption = aiAccessOption(form.aiAccess);
  const savedKeyForAccess =
    chatbot.hasApiKey && chatbot.apiKeyProvider === form.aiAccess;
  const usage = chatbot.freeUsage;
  const usageBarColor = usage.limitReached
    ? "bg-red-500"
    : usage.alertLevel >= 80
      ? "bg-amber-500"
      : "bg-brand-600";

  function update<K extends keyof ConfigForm>(key: K, value: ConfigForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function onLogoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG, JPG, WEBP, GIF or SVG).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("The logo must be smaller than 2 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      if (!result.startsWith("data:image/")) {
        setError("Could not read that image.");
        return;
      }
      setLogoName(file.name);
      update("avatarUrl", result);
    };
    reader.onerror = () => setError("Could not read that image.");
    reader.readAsDataURL(file);
  }

  function reset() {
    setForm(toForm(chatbot));
    setLogoName(null);
    setError(null);
    setEditorKey((key) => key + 1);
  }

  /** Cancel discards the edits and goes back to the chatbots list. */
  function cancel() {
    reset();
    router.push("/dashboard/chatbots");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const response = await fetch(`/api/chatbots/${chatbot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          // A saved logo comes back as a URL; only a fresh upload is a data URL.
          avatarUrl: form.avatarUrl.startsWith("data:") ? form.avatarUrl : "",
          dialect: isArabic ? form.dialect : "",
          apiKey: form.apiKey,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        chatbot?: ChatbotRow;
      };

      if (!response.ok || !data.chatbot) {
        setError(data.error || "Could not save these settings.");
        return;
      }

      onSaved(data.chatbot);
      setForm(toForm(data.chatbot));
      setLogoName(null);
      toastSuccess("Chatbot settings saved.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {chatbot.lastAiError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p className="font-semibold">
            This chatbot&apos;s saved API key failed on the last request.
          </p>
          <p className="mt-1">{chatbot.lastAiError}</p>
          {chatbot.lastAiErrorAt && (
            <p className="mt-1 text-xs text-amber-700">
              Last failure:{" "}
              {new Date(chatbot.lastAiErrorAt)
                .toISOString()
                .replace("T", " ")
                .slice(0, 16)}{" "}
              UTC
            </p>
          )}
          <p className="mt-1 text-xs text-amber-700">
            Visitors get your fallback message until the key works again. Enter
            a valid key below.
          </p>
        </div>
      )}

      {form.aiAccess === "free" && usage.alertLevel >= 80 && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-sm ${
            usage.limitReached
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-semibold">
            {usage.limitReached
              ? "Free limit reached."
              : `You've used ${usage.percent}% of this chatbot's free AI replies.`}
          </p>
          <p className="mt-1 text-xs">
            {usage.used} / {usage.cap} used · resets {usage.resetsLabel}. Add
            your own API key for unlimited replies.
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <label className="block">
          <span className={labelClass}>Chatbot Name</span>
          <input
            type="text"
            value={form.name}
            onChange={(event) => update("name", event.target.value)}
            required
            maxLength={80}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className={labelClass}>Welcome Message</span>
          <input
            type="text"
            value={form.welcomeMessage}
            onChange={(event) => update("welcomeMessage", event.target.value)}
            maxLength={500}
            className={inputClass}
          />
        </label>

        <div>
          <span className={labelClass}>Chatbot Logo</span>
          <div className="flex items-center gap-3">
            {form.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={form.avatarUrl}
                alt=""
                className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-zinc-300"
              />
            ) : (
              <RobotAvatar avatarUrl={null} />
            )}
            <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50">
              <IconUpload />
              <span className="block max-w-[180px] truncate">
                {logoName ?? (form.avatarUrl ? "Change logo" : "Choose File")}
              </span>              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="sr-only"
                onChange={onLogoChange}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="block">
          <span className={labelClass}>Model</span>
          <select
            value={form.aiAccess}
            onChange={(event) =>
              update("aiAccess", event.target.value as AiAccess)
            }
            className={inputClass}
          >
            {AI_ACCESS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        {form.aiAccess === "free" ? (
          <div className="sm:col-span-1 xl:col-span-1">
            <span className={labelClass}>Free AI replies</span>
            <div className="rounded-lg border border-zinc-300 bg-white px-3 py-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-3 text-sm text-zinc-700">
                <span>
                  <strong className="font-semibold">{usage.used}</strong> /{" "}
                  {usage.cap} free AI replies this month
                </span>
                <span className="shrink-0 text-xs text-zinc-500">
                  resets {usage.resetsLabel}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200">
                <div
                  className={`h-full rounded-full transition-all ${usageBarColor}`}
                  style={{ width: `${Math.max(2, usage.percent)}%` }}
                />
              </div>
            </div>
            <p
              className={`mt-1 text-xs ${
                usage.limitReached
                  ? "font-semibold text-red-600"
                  : usage.alertLevel >= 80
                    ? "text-amber-700"
                    : "text-zinc-500"
              }`}
            >
              {usage.limitReached
                ? "Free limit reached. Add your own API key for unlimited replies."
                : "Only AI-generated replies count toward the free limit."}
            </p>
          </div>
        ) : (
          <div className="sm:col-span-1 xl:col-span-1">
            <span className={labelClass}>API Key</span>
            <input
              type="password"
              value={form.apiKey}
              onChange={(event) => update("apiKey", event.target.value)}
              autoComplete="off"
              required={!savedKeyForAccess}
              placeholder={
                savedKeyForAccess
                  ? `Saved (${chatbot.apiKeyMask ?? "••••"}) — leave blank to keep`
                  : `Paste your ${accessOption.keyLabel ?? "API"} key`
              }
              className={inputClass}
            />
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              {savedKeyForAccess ? (
                <span>
                  Stored encrypted · {chatbot.apiKeyMask ?? "••••"}
                </span>
              ) : (
                <span>Required for this option</span>
              )}
              <span className="font-semibold text-emerald-700">
                Unlimited AI replies
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">{accessOption.keyHelp}</p>
          </div>
        )}

        <div>
          <span className={labelClass}>Language</span>
          <FlagSelect
            value={form.language}
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                language: value,
                dialect:
                  value === "ar" ? current.dialect || "sd" : "",
              }))
            }
            options={LANGUAGES}
          />
        </div>

        <div>
          <span className={labelClass}>Dialect</span>
          <FlagSelect
            value={isArabic ? form.dialect : ""}
            onChange={(value) => update("dialect", value)}
            options={ARABIC_DIALECTS}
            disabled={!isArabic}
            placeholder="—"
          />
        </div>
      </div>

      <div>
        <span className={labelClass}>System Instructions</span>
        <RichTextEditor
          key={editorKey}
          initialHtml={form.instructions || DEFAULT_INSTRUCTIONS}
          maxLength={300000}
          onChange={(html) => update("instructions", html)}
        />
      </div>

      <label className="block">
        <span className={labelClass}>Fallback Message</span>
        <textarea
          rows={3}
          value={form.fallbackMessage}
          onChange={(event) => update("fallbackMessage", event.target.value)}
          maxLength={1000}
          className={`${inputClass} resize-y`}
        />
      </label>

      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
        <button
          type="button"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-zinc-800 transition hover:bg-zinc-100"
        >
          <span className="inline-flex items-center gap-2">
            <IconSettings />
            Advanced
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
          <div className="border-t border-zinc-200 bg-white px-4 py-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Stepper
                label="Temperature"
                value={form.temperature}
                onChange={(value) => update("temperature", value)}
                step={0.1}
                max={2}
                precision={1}
              />
              <Stepper
                label="Maximum Output Tokens"
                value={form.maxOutputTokens}
                onChange={(value) => update("maxOutputTokens", value)}
                step={50}
                min={1}
                max={100000}
              />
              <Stepper
                label="Message History Length"
                value={form.messageHistoryLength}
                onChange={(value) => update("messageHistoryLength", value)}
                max={100}
              />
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

      <div className="flex justify-end gap-2 border-t border-zinc-200 pt-4">
        <button
          type="button"
          onClick={cancel}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <IconX />
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          <IconCheck />
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}


function EmptyPanel({ title }: { title: string }) {
  return (
    <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/60 px-5 py-16 text-center">
      <p className="text-sm font-medium text-zinc-700">{title}</p>
      <p className="mt-1 text-sm text-zinc-500">Nothing here yet.</p>
    </div>
  );
}

