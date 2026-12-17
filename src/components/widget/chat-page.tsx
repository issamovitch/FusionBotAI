"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { AudioPlayer } from "@/components/flows/audio-player";
import { FlowMessage } from "@/components/flows/flow-message";
import {
  businessHoursStatus,
  type BusinessHoursConfig,
} from "@/lib/business-hours";
import { DEFAULT_FLOW_MESSAGE_DELAY_MS } from "@/lib/flows/delays";
import { safeMediaUrl } from "@/lib/flows/media";
import {
  buttonsPayload,
  cardPayload,
  mediaPayload,
  voicePayload,
  type MessagePayload,
  type PayloadButton,
} from "@/lib/flows/message-payload";
import {
  enabledBuiltIns,
  MENU_LABELS,
  menuHasEntries,
  normalizeMenuConfig,
  type BotMenuConfig,
  type BuiltInMenuAction,
} from "@/lib/menu-config";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { useStickToBottom } from "@/lib/use-stick-to-bottom";
import { getWidgetFontOption } from "@/lib/widget-fonts";
import {
  normalizeWidgetTheme,
  widgetThemeCss,
  type WidgetTheme,
} from "@/lib/widget-theme";

export type PublicChatbot = {
  name: string;
  avatarUrl: string | null;
  welcomeMessage: string;
  color: string;
  language: string;
  sttEnabled?: boolean;
  /** Widget header menu configured in Tools → Chatbot Menu. */
  menu?: BotMenuConfig;
};

const MAX_RECORDING_SECONDS = 30;

/** Served from `public/uploads/preview/` so `safeMediaUrl` accepts it. */
const PREVIEW_AUDIO = "/uploads/preview/sample-voice.mp3";

function formatRecordTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(safe % 60).padStart(2, "0")}`;
}

function voiceFileFromBlob(blob: Blob): File {
  const mime = (blob.type || "").split(";")[0].trim().toLowerCase();
  if (mime === "audio/mp4" || mime === "audio/m4a" || mime === "audio/x-m4a") {
    return new File([blob], "voice.m4a", { type: "audio/mp4" });
  }
  if (mime === "audio/ogg") {
    return new File([blob], "voice.ogg", { type: "audio/ogg" });
  }
  if (mime === "audio/wav" || mime === "audio/x-wav") {
    return new File([blob], "voice.wav", { type: "audio/wav" });
  }
  if (mime === "audio/mpeg" || mime === "audio/mp3") {
    return new File([blob], "voice.mp3", { type: "audio/mpeg" });
  }
  return new File([blob], "voice.webm", { type: "audio/webm" });
}

type Message = {
  key: string;
  id?: string;
  text: string;
  from: "bot" | "user";
  payload?: MessagePayload | null;
};

type MenuIconKind = BuiltInMenuAction | "url" | "flow";

function MenuItemIcon({ kind }: { kind: MenuIconKind }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true as const,
    className: "shrink-0",
  };
  if (kind === "restart") {
    return (
      <svg {...common}>
        <path
          d="M20 11a8 8 0 0 0-14.5-4.6L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.6L20 16M20 20v-4h-4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "handoff") {
    return (
      <svg {...common}>
        <circle
          cx="12"
          cy="8"
          r="3.2"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M5 20c0-3.2 3.1-5 7-5s7 1.8 7 5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === "url") {
    return (
      <svg {...common}>
        <path
          d="M14 5h5v5M19 5l-8 8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V8.5A1.5 1.5 0 0 1 6.5 7H11"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M10 8.5 15.5 12 10 15.5v-7Z"
        fill="currentColor"
      />
    </svg>
  );
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Sample thread shown in the dashboard preview (no network calls). */
function previewMessages(): Message[] {
  return [
    {
      key: "preview-bot-text",
      text: "Hi! How can I help you today?",
      from: "bot",
    },
    {
      key: "preview-visitor-text",
      text: "I'd like to see your plans.",
      from: "user",
    },
    {
      key: "preview-buttons",
      text: "Pick an option:",
      from: "bot",
      payload: buttonsPayload("Pick an option:", [
        { label: "See pricing", action: { type: "url", url: "#" } },
        { label: "Talk to a human", action: { type: "url", url: "#" } },
      ]),
    },
    {
      key: "preview-card",
      text: "Starter plan",
      from: "bot",
      payload: cardPayload({
        imageUrl: "",
        title: "Starter plan",
        text: "Everything you need to get going.",
        buttons: [
          { label: "Choose Starter", action: { type: "url", url: "#" } },
        ],
      }),
    },
    {
      key: "preview-audio",
      text: "Here is a sample voice reply.",
      from: "bot",
      payload: voicePayload("Here is a sample voice reply.", PREVIEW_AUDIO),
    },
  ];
}

/** Standalone page: the same cb_vid contract as the embed script. */
function localVisitorId(): string {
  try {
    const raw = window.localStorage.getItem("cb_vid");
    if (raw) {
      const saved = JSON.parse(raw) as { id?: unknown; t?: unknown };
      if (
        typeof saved.id === "string" &&
        typeof saved.t === "number" &&
        Date.now() - saved.t < YEAR_MS
      ) {
        window.localStorage.setItem(
          "cb_vid",
          JSON.stringify({ id: saved.id, t: Date.now() }),
        );
        return saved.id;
      }
    }
  } catch {
    /* fall through and create a new id */
  }

  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  try {
    window.localStorage.setItem("cb_vid", JSON.stringify({ id, t: Date.now() }));
  } catch {
    /* storage blocked */
  }
  return id;
}

export function ChatPage({
  bot,
  publicId,
  theme: initialTheme,
  embed = false,
  preview = false,
  visitorId,
  embedOrigin = null,
  businessHours,
  initialBusinessHoursOpen = true,
}: {
  bot: PublicChatbot;
  publicId: string;
  theme: WidgetTheme;
  embed?: boolean;
  /** Style tab preview: sample thread, live theme messages, no network. */
  preview?: boolean;
  visitorId?: string | null;
  /** Origin of the page hosting the widget iframe (allowed-domains check). */
  embedOrigin?: string | null;
  /** Business hours config, evaluated live in the widget for status/banner. */
  businessHours?: BusinessHoursConfig;
  initialBusinessHoursOpen?: boolean;
}) {
  const [theme, setTheme] = useState<WidgetTheme>(() =>
    normalizeWidgetTheme(initialTheme),
  );
  const [previewAvatar, setPreviewAvatar] = useState<string | null | undefined>(
    undefined,
  );
  const [messages, setMessages] = useState<Message[]>(() =>
    preview
      ? previewMessages()
      : [{ key: "welcome", text: bot.welcomeMessage, from: "bot" }],
  );
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  // The visitor id lives in localStorage, so resolve it on the client only.
  const [visitor] = useState<string | null>(() =>
    visitorId ?? (typeof window === "undefined" ? null : localVisitorId()),
  );
  const [fallbackOrigin] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.location.origin,
  );
  const sourceOrigin = embedOrigin ?? fallbackOrigin;
  const [contactId, setContactId] = useState<string | null>(null);
  const [handedOff, setHandedOff] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAction, setMenuAction] = useState<BuiltInMenuAction | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [autoplayAudioId, setAutoplayAudioId] = useState<string | null>(null);
  const [businessHoursOpen, setBusinessHoursOpen] = useState(
    initialBusinessHoursOpen,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Focus the composer again once the in-flight turn releases it. */
  const refocusRef = useRef(false);
  /** A POST turn owns the reveal order until all its messages are shown. */
  const turnActiveRef = useRef(false);
  const realtimeBufferRef = useRef<RealtimeMessage[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordTicksRef = useRef(0);
  const recordDiscardRef = useRef(false);

  const css = useMemo(() => widgetThemeCss(theme), [theme]);
  const displayAvatar =
    previewAvatar !== undefined ? previewAvatar : bot.avatarUrl;
  const showRecord = preview || Boolean(bot.sttEnabled);
  const menu = useMemo(() => normalizeMenuConfig(bot.menu), [bot.menu]);
  const menuVisible = menuHasEntries(menu);
  const builtInItems = useMemo(() => enabledBuiltIns(menu), [menu]);
  const originParam = sourceOrigin
    ? `&embedOrigin=${encodeURIComponent(sourceOrigin)}`
    : "";
  const away = Boolean(businessHours?.enabled) && !businessHoursOpen;
  const headerStatus = away ? "Away" : theme.subtitle || "Online";
  const configuredOfflineMessage = businessHours?.offlineMessage.trim() ?? "";
  const offlineBanner =
    away &&
    configuredOfflineMessage &&
    configuredOfflineMessage.toLowerCase() !== "offline"
      ? configuredOfflineMessage
      : "";

  useStickToBottom(listRef, contentRef);

  // Re-evaluate business hours live while the widget stays open.
  useEffect(() => {
    if (!businessHours) return;
    let timer: number | undefined;
    const schedule = () => {
      const now = Date.now();
      const delay = 60_000 - (now % 60_000) + 150;
      timer = window.setTimeout(update, Math.max(1_000, delay));
    };
    const update = () => {
      setBusinessHoursOpen(businessHoursStatus(businessHours).isOpen);
      schedule();
    };
    timer = window.setTimeout(update, 500);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [businessHours]);

  // The Style tab posts the unsaved form values into this iframe.
  useEffect(() => {
    if (!preview) return;
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: unknown;
        theme?: unknown;
        avatarUrl?: unknown;
      } | null;
      if (!data || data.type !== "fusionbot:preview-theme") return;
      setTheme(normalizeWidgetTheme(data.theme));
      if (data.avatarUrl === null || typeof data.avatarUrl === "string") {
        setPreviewAvatar(data.avatarUrl as string | null);
      }
    }
    window.addEventListener("message", onMessage);
    const announce = () => {
      window.parent?.postMessage(
        { type: "fusionbot:preview-ready" },
        window.location.origin,
      );
    };
    announce();
    const timer = window.setTimeout(announce, 400);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, [preview]);

  useEffect(() => {
    if (sending || !refocusRef.current) return;
    refocusRef.current = false;
    inputRef.current?.focus();
  }, [sending]);

  // Make sure a newly selected preview font actually loads and repaints.
  useEffect(() => {
    if (!preview || theme.font === "system") return;
    if (typeof document === "undefined" || !document.fonts) return;
    const family = getWidgetFontOption(theme.font).label;
    void document.fonts.load(`16px "${family}"`).catch(() => {
      /* the stack still falls back cleanly */
    });
  }, [preview, theme.font]);

  useEffect(
    () => () => {
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            /* already stopped */
          }
        }
      }
      recordStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordStreamRef.current = null;
      recordTicksRef.current = 0;
    },
    [],
  );

  // Load the visitor's previous messages so a reload keeps the thread.
  useEffect(() => {
    if (preview || !visitor) return;
    let cancelled = false;

    fetch(
      `/api/chat?botId=${encodeURIComponent(publicId)}&visitorId=${encodeURIComponent(
        visitor,
      )}&channel=web${originParam}`,
    )
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (
          data:
            | {
                contactId?: string | null;
                handoff?: boolean;
                messages?: {
                  id: string;
                  role: string;
                  content: string;
                  payload?: MessagePayload | null;
                }[];
              }
            | null,
        ) => {
          if (cancelled) return;
          setContactId(data?.contactId ?? null);
          setHandedOff(Boolean(data?.handoff));
          const history = data?.messages ?? [];
          if (history.length === 0) return;

          setMessages((current) => {
            // Don't clobber a message the visitor already sent.
            if (current.length > 1) return current;
            return history.map((message) => ({
              key: message.id,
              id: message.id,
              text: message.content,
              from: message.role === "user" ? "user" : "bot",
              payload: message.payload ?? null,
            }));
          });
        },
      )
      .catch(() => {
        /* history is optional */
      });

    return () => {
      cancelled = true;
    };
  }, [preview, publicId, visitor, originParam]);

  function applyIncoming(message: RealtimeMessage) {
    if (
      message.role !== "user" &&
      message.payload?.kind === "voice" &&
      message.id
    ) {
      setAutoplayAudioId(message.id);
    }
    setMessages((current) => {
      const index = current.findIndex(
        (entry) =>
          entry.id === message.id ||
          (message.clientId ? entry.key === `local:${message.clientId}` : false),
      );

      const next: Message = {
        key: message.id,
        id: message.id,
        text: message.content,
        from: message.role === "user" ? "user" : "bot",
        payload: message.payload ?? null,
      };

      if (index === -1) return [...current, next];

      // Same id means an update (e.g. a duplicate echo), not a new bubble:
      // replace it in place.
      const copy = current.slice();
      copy[index] = next;
      return copy;
    });
  }

  // Live conversation: admin replies and bot replies arrive instantly, and
  // the visitor's own messages are echoed to any other open widget tab.
  useRealtime({
    tokenUrl:
      !preview && visitor
        ? `/api/realtime/visitor?botId=${encodeURIComponent(
            publicId,
          )}&visitorId=${encodeURIComponent(
            visitor,
          )}&channel=web${originParam}`
        : null,
    enabled: !preview && Boolean(visitor && contactId),
    onEvent: (event) => {
      if (event.type === "handoff") {
        if (!contactId || event.contactId === contactId) {
          setHandedOff(Boolean(event.active));
        }
        return;
      }
      if (event.type !== "message") return;
      if (contactId && event.contactId !== contactId) return;
      // While a POST response is revealing its messages, keep live echoes
      // behind the reveal so the thread never jumps ahead.
      if (turnActiveRef.current) {
        realtimeBufferRef.current.push(event.message);
        return;
      }
      applyIncoming(event.message);
    },
  });

  function close() {
    if (window.parent !== window) {
      window.parent.postMessage({ type: "fusionbot:close" }, "*");
    }
  }

  function addMessage(text: string, from: "bot" | "user", key = newId()) {
    setMessages((current) => [...current, { key, text, from }]);
  }

  function beginTurn() {
    turnActiveRef.current = true;
    realtimeBufferRef.current = [];
    setSending(true);
    setTyping(true);
  }

  function endTurn() {
    const buffered = realtimeBufferRef.current;
    realtimeBufferRef.current = [];
    for (const message of buffered) applyIncoming(message);
    turnActiveRef.current = false;
    setSending(false);
    setTyping(false);
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Adds the turn's messages in order, pausing with a typing indicator. */
  async function revealTurn(turnMessages: RealtimeMessage[]) {
    setTyping(false);
    for (const message of turnMessages) {
      const delay =
        message.role === "user"
          ? 0
          : Math.max(0, message.delayBeforeMs ?? 0);
      if (delay > 0) {
        // Only explicit Typing delay nodes show the typing indicator; the
        // default 0.4s stagger just spaces consecutive messages out.
        const showTyping = delay > DEFAULT_FLOW_MESSAGE_DELAY_MS;
        if (showTyping) setTyping(true);
        await sleep(delay);
        if (showTyping) setTyping(false);
      }
      applyIncoming(message);
    }
  }

  function clearRecordTimer() {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }

  function cleanupRecordStream() {
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
  }

  function stopRecording(discard = false) {
    clearRecordTimer();
    const recorder = recorderRef.current;
    recordDiscardRef.current = discard;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        cleanupRecordStream();
        recorderRef.current = null;
        setRecording(false);
        setRecordSeconds(0);
      }
      return;
    }
    cleanupRecordStream();
    recorderRef.current = null;
    recordTicksRef.current = 0;
    setRecording(false);
    setRecordSeconds(0);
  }

  async function startRecording() {
    if (preview || sending || recording) return;
    setVoiceError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setVoiceError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const preferred = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        "audio/ogg",
      ];
      const mimeType =
        preferred.find((type) =>
          typeof MediaRecorder.isTypeSupported === "function"
            ? MediaRecorder.isTypeSupported(type)
            : false,
        ) ?? "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recordChunksRef.current = [];
      recordDiscardRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        const discard = recordDiscardRef.current;
        recordDiscardRef.current = false;
        const ticks = recordTicksRef.current;
        recordTicksRef.current = 0;
        clearRecordTimer();
        cleanupRecordStream();
        recorderRef.current = null;
        setRecording(false);
        setRecordSeconds(0);
        if (discard) return;

        const blob = new Blob(chunks, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        if (blob.size <= 0) {
          setVoiceError("No audio was recorded. Please try again.");
          return;
        }
        const measuredSeconds = Math.min(
          MAX_RECORDING_SECONDS,
          Math.max(0.1, (ticks * 250) / 1000),
        );
        void sendVoice(blob, Math.round(measuredSeconds * 10) / 10);
      };

      recordTicksRef.current = 0;
      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);
      let ticks = 0;
      recordTimerRef.current = window.setInterval(() => {
        ticks += 1;
        recordTicksRef.current = ticks;
        const elapsedSeconds = (ticks * 250) / 1000;
        setRecordSeconds(
          Math.min(MAX_RECORDING_SECONDS, Math.floor(elapsedSeconds)),
        );
        if (elapsedSeconds >= MAX_RECORDING_SECONDS) {
          stopRecording(false);
        }
      }, 250);
    } catch {
      cleanupRecordStream();
      recorderRef.current = null;
      recordTicksRef.current = 0;
      setRecording(false);
      setRecordSeconds(0);
      setVoiceError("Microphone permission was denied or unavailable.");
    }
  }

  async function sendVoice(blob: Blob, duration: number) {
    if (preview || !visitor || sending) return;
    const clientId = newId();
    const localUrl = URL.createObjectURL(blob);
    const localFile = voiceFileFromBlob(blob);
    setVoiceError(null);
    setMessages((current) => [
      ...current,
      {
        key: `local:${clientId}`,
        text: "",
        from: "user",
        payload: mediaPayload("audio", localUrl, "", localFile.name, {
          duration,
          fileSize: blob.size,
        }),
      },
    ]);
    refocusRef.current = true;
    beginTurn();
    let shouldRevokeLocalUrl = false;

    try {
      const form = new FormData();
      form.append("botId", publicId);
      form.append("visitorId", visitor);
      form.append("channel", "web");
      form.append("clientId", clientId);
      form.append("duration", String(duration));
      if (sourceOrigin) form.append("embedOrigin", sourceOrigin);
      form.append("audio", localFile);
      const response = await fetch("/api/chat", {
        method: "POST",
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        contactId?: string;
        handoff?: boolean;
        silent?: boolean;
        messages?: RealtimeMessage[];
      };

      const echoed = data.messages ?? [];
      const replaced = echoed.some((message) => message.clientId === clientId);
      if (data.contactId) setContactId(data.contactId);
      if (data.handoff) setHandedOff(true);

      if (!response.ok && !replaced) {
        setMessages((current) =>
          current.filter((entry) => entry.key !== `local:${clientId}`),
        );
        shouldRevokeLocalUrl = true;
        addMessage(
          data.error || "Couldn't understand the audio, please try again or type.",
          "bot",
        );
        return;
      }

      await revealTurn(echoed);
      if (replaced) shouldRevokeLocalUrl = true;

      if (data.handoff) {
        // A human now owns this conversation; no bot reply is expected.
      } else if (!response.ok) {
        addMessage(
          data.error || "Sorry, something went wrong. Please try again.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      if (shouldRevokeLocalUrl) URL.revokeObjectURL(localUrl);
      endTurn();
    }
  }

  /** Runs a built-in widget menu action (Restart or Talk to a human). */
  async function runBuiltInMenu(action: BuiltInMenuAction) {
    setMenuOpen(false);
    const label = MENU_LABELS[action];

    if (preview) {
      if (action === "handoff") {
        setHandedOff(true);
        addMessage(label, "user");
      } else {
        setMessages([
          { key: "welcome", text: bot.welcomeMessage, from: "bot" },
          { key: newId(), text: label, from: "user" },
        ]);
        setDraft("");
        setTyping(false);
        setHandedOff(false);
      }
      return;
    }

    if (!visitor || sending || menuAction) return;
    setMenuAction(action);
    beginTurn();
    try {
      const response = await fetch("/api/chat/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          channel: "web",
          ...(sourceOrigin ? { embedOrigin: sourceOrigin } : {}),
          action,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        contactId?: string;
        handoff?: boolean;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);

      if (action === "handoff") {
        if (data.handoff === true) setHandedOff(true);
        await revealTurn(data.messages ?? []);
      } else {
        setHandedOff(Boolean(data.handoff));
        setMessages([
          { key: "welcome", text: bot.welcomeMessage, from: "bot" },
          ...(data.messages ?? []).map((message) => ({
            key: message.id,
            id: message.id,
            text: message.content,
            from:
              message.role === "user"
                ? ("user" as const)
                : ("bot" as const),
            payload: message.payload ?? null,
          })),
        ]);
        setDraft("");
        setTyping(false);
      }

      if (!response.ok) {
        addMessage(
          data.error || "That menu action could not be completed.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      endTurn();
      setMenuAction(null);
    }
  }

  async function sendText(raw: string) {
    const text = raw.trim();
    if (!text) return;

    if (preview) {
      addMessage(text, "user");
      setDraft("");
      window.setTimeout(() => {
        addMessage(
          "This is a live preview. Real visitors get your AI replies here.",
          "bot",
        );
      }, 350);
      return;
    }

    if (sending || !visitor) return;

    const clientId = newId();
    addMessage(text, "user", `local:${clientId}`);
    setDraft("");
    refocusRef.current = true;
    beginTurn();

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          message: text,
          channel: "web",
          clientId,
          ...(sourceOrigin ? { embedOrigin: sourceOrigin } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        contactId?: string;
        handoff?: boolean;
        silent?: boolean;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);
      if (data.handoff) setHandedOff(true);

      // The response carries the persisted messages, so the thread stays
      // correct even when Centrifugo is unreachable. Delays are only applied
      // here: history loads without them.
      const echoed = data.messages ?? [];
      await revealTurn(echoed);

      if (data.handoff) {
        // A human now owns this conversation; no bot reply is expected.
      } else if (!response.ok) {
        addMessage(
          data.error || "Sorry, something went wrong. Please try again.",
          "bot",
        );
      } else if (
        !data.reply &&
        !data.silent &&
        !echoed.some((message) => message.role !== "user")
      ) {
        addMessage(
          "Sorry, something went wrong. Please try again.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      endTurn();
    }
  }

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recording) return;
    void sendText(draft);
  }

  async function runButton(button: PayloadButton) {
    if (preview) {
      addMessage(
        `This is a preview — “${button.label}” works in the live widget.`,
        "bot",
      );
      return;
    }
    if (!visitor || sending || handedOff) return;
    beginTurn();

    try {
      const response = await fetch("/api/chat/click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          channel: "web",
          label: button.label,
          action: button.action,
          ...(button.save ? { save: button.save } : {}),
          ...(sourceOrigin ? { embedOrigin: sourceOrigin } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
        contactId?: string;
        handoff?: boolean;
        silent?: boolean;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);
      if (data.handoff) setHandedOff(true);
      await revealTurn(data.messages ?? []);

      if (data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }

      if (!response.ok && !data.handoff) {
        addMessage(
          data.error || "That action is not available right now.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      endTurn();
    }
  }

  const avatar = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={displayAvatar || "/fusionbot-logo.svg"}
      alt=""
      className="h-full w-full object-cover"
    />
  );

  return (
    <div className="fb-container flex h-dvh w-full flex-col overflow-hidden">
      <style key={theme.font}>{css}</style>

      <header className="fb-header relative flex shrink-0 items-center gap-3 px-4 py-3">
        <span className="fb-avatar flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden">
          {avatar}
        </span>
        <div className="min-w-0 flex-1">
          <p className="fb-title truncate text-sm font-semibold">{bot.name}</p>
          <p
            className="fb-subtitle flex items-center gap-1.5 text-[11px]"
            aria-live="polite"
          >
            <span
              className={`fb-status h-1.5 w-1.5 rounded-full${
                away ? " fb-status-away" : ""
              }`}
            />
            {headerStatus}
          </p>
        </div>
        <div className="relative flex items-center gap-1">
          {menuVisible ? (
            <>
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label="Menu"
                aria-expanded={menuOpen}
                disabled={sending || menuAction !== null}
                className="flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white/15 disabled:opacity-50"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4 7h16M4 12h16M4 17h16"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                </svg>
              </button>

              {menuOpen ? (
                <>
                  <button
                    type="button"
                    aria-label="Close menu"
                    tabIndex={-1}
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-20 cursor-default"
                  />
                  <div className="fb-menu absolute right-0 top-full z-30 mt-1 w-52 overflow-hidden rounded-xl border py-1 shadow-lg">
                    {builtInItems.map((action) => (
                      <button
                        key={action}
                        type="button"
                        onClick={() => void runBuiltInMenu(action)}
                        disabled={sending || menuAction !== null}
                        className="fb-menu-item flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium transition hover:bg-black/5 disabled:opacity-50"
                      >
                        <MenuItemIcon kind={action} />
                        <span>
                          {menuAction === action
                            ? `${MENU_LABELS[action]}…`
                            : MENU_LABELS[action]}
                        </span>
                      </button>
                    ))}
                    {menu.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void runButton({
                            label: item.label,
                            action:
                              item.action === "url"
                                ? { type: "url", url: item.url ?? "" }
                                : {
                                    type: "flow",
                                    flowId: item.flowId ?? "",
                                  },
                          });
                        }}
                        disabled={sending || menuAction !== null}
                        className="fb-menu-item flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium transition hover:bg-black/5 disabled:opacity-50"
                      >
                        <MenuItemIcon kind={item.action} />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </>
          ) : null}

          {embed && (
            <button
              type="button"
              onClick={close}
              aria-label="Close chat"
              className="flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white/15"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6 6l12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}
        </div>
      </header>

      {offlineBanner ? (
        <p className="fb-notice shrink-0 border-b px-4 py-2 text-[11px] leading-relaxed">
          {offlineBanner}
        </p>
      ) : null}

      <div
        ref={listRef}
        className="fb-body scroll-auto flex-1 overflow-y-auto px-4 py-4 [overflow-anchor:none]"
      >
        <div ref={contentRef} className="space-y-2.5">
          {messages.map((message) => {
            const userAudioPayload =
              message.from === "user" && message.payload?.kind === "audio"
                ? message.payload
                : null;
            const rawUserAudioUrl = userAudioPayload?.url ?? "";
            const userAudioUrl = rawUserAudioUrl.startsWith("blob:")
              ? rawUserAudioUrl
              : safeMediaUrl(rawUserAudioUrl);
            return (
              <div
                key={message.key}
                className={`${
                  message.from === "bot"
                    ? "fb-bubble-bot"
                    : "fb-bubble-visitor ml-auto whitespace-pre-wrap"
                } max-w-[85%] break-words px-3.5 py-2.5 text-sm leading-relaxed`}
              >
                <div className="fb-bubble-text whitespace-pre-wrap">
                  {message.from === "bot" ? (
                    <FlowMessage
                      text={message.text}
                      payload={message.payload}
                      autoPlayAudio={message.key === autoplayAudioId}
                      onAction={(button) => void runButton(button)}
                    />
                  ) : userAudioUrl ? (
                    <AudioPlayer
                      src={userAudioUrl}
                      duration={userAudioPayload?.duration}
                      className="max-w-[240px]"
                    />
                  ) : (
                    message.text
                  )}
                </div>
              </div>
            );
          })}

          {typing && (
            <div className="fb-typing flex w-16 items-center justify-center gap-1 border px-3.5 py-3">
              <span className="fb-typing-dot h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.2s]" />
              <span className="fb-typing-dot h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.1s]" />
              <span className="fb-typing-dot h-1.5 w-1.5 animate-bounce rounded-full" />
            </div>
          )}
        </div>
      </div>

      {handedOff ? (
        <p className="fb-notice flex items-center gap-1.5 border-t px-4 py-2 text-[11px]">
          <span className="font-semibold">A team member will reply here.</span>
          <span>Your messages are still delivered.</span>
        </p>
      ) : null}

      {showRecord && (recording || voiceError) ? (
        <div
          role={voiceError && !recording ? "alert" : "status"}
          className={`${
            recording ? "fb-recording-bar" : "fb-notice"
          } flex shrink-0 items-center justify-center gap-2 border-t px-4 py-1.5 text-[11px]`}
        >
          {recording ? (
            <>
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              <span className="font-semibold">
                Recording {formatRecordTime(recordSeconds)} / 0:30
              </span>
              <span>Tap stop to send</span>
            </>
          ) : (
            voiceError
          )}
        </div>
      ) : null}

      <form
        onSubmit={send}
        className={`fb-composer flex shrink-0 items-center gap-2 border-t p-2.5 ${
          showRecord && (recording || voiceError) ? "border-t-0" : ""
        }`}
      >
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={
            recording ? "Recording voice message…" : "Type your message…"
          }
          aria-label="Message"
          disabled={recording}
          className="fb-input min-w-0 flex-1 border px-3 py-2.5 text-sm outline-none disabled:opacity-70"
        />
        {showRecord ? (
          <button
            type="button"
            onClick={() => {
              if (preview) return;
              if (recording) {
                stopRecording(false);
              } else {
                void startRecording();
              }
            }}
            disabled={preview || (sending && !recording)}
            aria-label={
              recording ? "Stop recording and send" : "Record voice message"
            }
            title={
              preview
                ? "Voice messages in the live widget"
                : recording
                  ? "Stop and send"
                  : "Record voice message"
            }
            className={`fb-record ${
              recording ? "fb-recording" : ""
            } flex h-10 w-10 shrink-0 items-center justify-center border transition disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {recording ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7" />
              </svg>
            )}
          </button>
        ) : null}
        <button
          type="submit"
          aria-label="Send message"
          disabled={sending || recording || !draft.trim()}
          className="fb-send flex h-10 w-10 shrink-0 items-center justify-center transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m4 11.5 16-7-7 16-2.2-6.8L4 11.5Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </form>
    </div>
  );
}
