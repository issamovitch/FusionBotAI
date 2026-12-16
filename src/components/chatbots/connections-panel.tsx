"use client";

import { useEffect, useRef, useState } from "react";

import {
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconCheck, IconWarning } from "@/components/ui/icons";

type StripeState = {
  connected: boolean;
  masked: string | null;
  webhookConnected: boolean;
  appUrlIsHttps: boolean;
};

type ElevenLabsState = {
  connected: boolean;
  masked: string | null;
  voiceId: string;
  ttsEnabled: boolean;
  sttEnabled: boolean;
};

type ElevenLabsVoice = {
  id: string;
  name: string;
  previewUrl: string | null;
  category: string;
};

function VoiceSwitch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-60 ${
        checked
          ? "border-emerald-500 bg-emerald-500"
          : "border-zinc-300 bg-zinc-300"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function ConnectionsPanel({ botId }: { botId: string }) {
  const [loading, setLoading] = useState(true);

  const [stripe, setStripe] = useState<StripeState>({
    connected: false,
    masked: null,
    webhookConnected: false,
    appUrlIsHttps: true,
  });
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [eleven, setEleven] = useState<ElevenLabsState>({
    connected: false,
    masked: null,
    voiceId: "",
    ttsEnabled: false,
    sttEnabled: false,
  });
  const [elevenKey, setElevenKey] = useState("");
  const [elevenSaving, setElevenSaving] = useState(false);
  const [elevenUpdating, setElevenUpdating] = useState(false);
  const [elevenError, setElevenError] = useState<string | null>(null);
  const [elevenSaved, setElevenSaved] = useState(false);
  const [voices, setVoices] = useState<ElevenLabsVoice[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(true);
  const [voicesReloadKey, setVoicesReloadKey] = useState(0);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const previewRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/connections`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          stripe?: StripeState;
          elevenlabs?: ElevenLabsState;
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data.error || "Could not load connections.");
        }
        if (data.stripe) setStripe(data.stripe);
        if (data.elevenlabs) {
          setEleven(data.elevenlabs);
          setVoicesLoading(Boolean(data.elevenlabs.connected));
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load connections.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId]);

  useEffect(() => {
    if (!eleven.connected) return;
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/connections/elevenlabs/voices`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          voices?: ElevenLabsVoice[];
          error?: string;
        };
        if (!response.ok || !data.voices) {
          throw new Error(data.error || "Could not load ElevenLabs voices.");
        }
        return data.voices;
      })
      .then((rows) => {
        if (cancelled) return;
        setVoices(rows);
        setVoicesError(null);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setVoicesError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load ElevenLabs voices.",
        );
      })
      .finally(() => {
        if (!cancelled) setVoicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId, eleven.connected, eleven.masked, voicesReloadKey]);

  useEffect(
    () => () => {
      previewRef.current?.pause();
      previewRef.current = null;
    },
    [],
  );

  function stopPreview() {
    previewRef.current?.pause();
    previewRef.current = null;
    setPreviewing(false);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = key.trim();
    if (!value || saving) return;

    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stripeSecretKey: value }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        stripe?: StripeState;
        error?: string;
      };
      if (!response.ok || !data.stripe) {
        throw new Error(data.error || "Could not save the Stripe key.");
      }
      setStripe(data.stripe);
      setKey("");
      setSaved(true);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the Stripe key.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    if (saving || !stripe.connected) return;
    if (!window.confirm("Disconnect this Stripe account from the chatbot?")) {
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stripeSecretKey: null }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        stripe?: StripeState;
        error?: string;
      };
      if (!response.ok || !data.stripe) {
        throw new Error(data.error || "Could not disconnect Stripe.");
      }
      setStripe(data.stripe);
      setKey("");
    } catch (disconnectError) {
      setError(
        disconnectError instanceof Error
          ? disconnectError.message
          : "Could not disconnect Stripe.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveElevenKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = elevenKey.trim();
    if (!value || elevenSaving || elevenUpdating) return;

    setElevenSaving(true);
    setElevenError(null);
    setElevenSaved(false);
    stopPreview();
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ elevenlabsApiKey: value }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        elevenlabs?: ElevenLabsState;
        error?: string;
      };
      if (!response.ok || !data.elevenlabs) {
        throw new Error(data.error || "Could not save the ElevenLabs key.");
      }
      setEleven(data.elevenlabs);
      setElevenKey("");
      setElevenSaved(true);
      setVoices([]);
      setVoicesError(null);
      setVoicesLoading(Boolean(data.elevenlabs.connected));
      setVoicesReloadKey((value) => value + 1);
    } catch (saveError) {
      setElevenError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the ElevenLabs key.",
      );
    } finally {
      setElevenSaving(false);
    }
  }

  async function disconnectEleven() {
    if (elevenSaving || elevenUpdating || !eleven.connected) return;
    if (!window.confirm("Disconnect ElevenLabs from the chatbot?")) return;
    setElevenSaving(true);
    setElevenError(null);
    setElevenSaved(false);
    stopPreview();
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ elevenlabsApiKey: null }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        elevenlabs?: ElevenLabsState;
        error?: string;
      };
      if (!response.ok || !data.elevenlabs) {
        throw new Error(data.error || "Could not disconnect ElevenLabs.");
      }
      setEleven(data.elevenlabs);
      setElevenKey("");
      setVoices([]);
      setVoicesError(null);
      setVoicesLoading(false);
    } catch (disconnectError) {
      setElevenError(
        disconnectError instanceof Error
          ? disconnectError.message
          : "Could not disconnect ElevenLabs.",
      );
    } finally {
      setElevenSaving(false);
    }
  }

  async function updateElevenLabs(
    patch: Partial<{
      elevenlabsVoiceId: string;
      elevenlabsTtsEnabled: boolean;
      elevenlabsSttEnabled: boolean;
    }>,
  ) {
    if (elevenUpdating || elevenSaving) return;
    setElevenUpdating(true);
    setElevenError(null);
    setElevenSaved(false);
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await response.json().catch(() => ({}))) as {
        elevenlabs?: ElevenLabsState;
        error?: string;
      };
      if (!response.ok || !data.elevenlabs) {
        throw new Error(
          data.error || "Could not save ElevenLabs voice settings.",
        );
      }
      setEleven(data.elevenlabs);
    } catch (updateError) {
      setElevenError(
        updateError instanceof Error
          ? updateError.message
          : "Could not save ElevenLabs voice settings.",
      );
    } finally {
      setElevenUpdating(false);
    }
  }

  function testVoice() {
    if (previewing) {
      stopPreview();
      return;
    }
    const selected = voices.find((voice) => voice.id === eleven.voiceId);
    if (!selected?.previewUrl) return;
    setElevenError(null);
    const audio = new Audio(selected.previewUrl);
    previewRef.current = audio;
    audio.onended = () => {
      if (previewRef.current === audio) previewRef.current = null;
      setPreviewing(false);
    };
    audio.onerror = () => {
      if (previewRef.current === audio) previewRef.current = null;
      setPreviewing(false);
      setElevenError("Could not play the selected voice preview.");
    };
    setPreviewing(true);
    void audio.play().catch(() => {
      if (previewRef.current === audio) previewRef.current = null;
      setPreviewing(false);
      setElevenError("The browser blocked audio playback. Try again.");
    });
  }

  const selectedVoice = voices.find((voice) => voice.id === eleven.voiceId);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#635BFF] text-[15px] font-black leading-none text-white shadow-sm"
              aria-hidden="true"
            >
              S
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Stripe</h3>
          </span>
          {stripe.connected ? (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                <IconCheck /> Connected {stripe.masked}
              </span>
              {stripe.webhookConnected ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                  <IconCheck /> Webhook connected
                </span>
              ) : (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                  Webhook not connected
                </span>
              )}
            </>
          ) : (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-zinc-500">
              Not connected
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-5 text-zinc-500">
          Each chatbot uses its own Stripe secret key for the Stripe checkout
          node. The key is validated with Stripe, stored encrypted, and only
          the last four characters are ever shown. Payment confirmation
          webhooks are created automatically on this Stripe account and their
          signing secret is stored encrypted too.
        </p>

        {!loading && !stripe.appUrlIsHttps ? (
          <p className="mt-4 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
            <IconWarning />
            <span>
              Webhooks need a public https URL. Set <code>APP_URL</code> to
              your https ngrok or production address, then save the Stripe key
              again to connect the webhook.
            </span>
          </p>
        ) : null}

        {loading ? (
          <p className="mt-4 text-xs text-zinc-500">Loading connections…</p>
        ) : (
          <form onSubmit={save} className="mt-4 space-y-3">
            <label className="block">
              <span className={labelClass}>
                {stripe.connected ? "Replace secret key" : "Secret key"}
              </span>
              <input
                type="password"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                autoComplete="off"
                placeholder="sk_live_… or sk_test_…"
                className={inputClass}
                disabled={saving}
              />
            </label>

            {error ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                <IconWarning />
                {error}
              </p>
            ) : null}
            {saved ? (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                Stripe key validated and saved.
                {stripe.webhookConnected
                  ? " Webhook connected."
                  : stripe.appUrlIsHttps
                    ? ""
                    : " Webhook was not created because APP_URL is not https."}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={saving || !key.trim()}
              >
                {saving ? "Validating…" : "Save & validate key"}
              </button>
              {stripe.connected ? (
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => void disconnect()}
                  disabled={saving}
                >
                  Disconnect
                </button>
              ) : null}
            </div>
          </form>
        )}
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-900 text-[11px] font-black leading-none text-white shadow-sm"
              aria-hidden="true"
            >
              E
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">ElevenLabs</h3>
          </span>
          {eleven.connected ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
              <IconCheck /> Connected {eleven.masked}
            </span>
          ) : (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-zinc-500">
              Not connected
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-5 text-zinc-500">
          Each chatbot uses its own ElevenLabs API key for voice replies and
          voice messages. The key is validated with ElevenLabs, stored
          encrypted, and only the last four characters are ever shown.
        </p>

        {loading ? (
          <p className="mt-4 text-xs text-zinc-500">Loading connections…</p>
        ) : (
          <>
            <form onSubmit={saveElevenKey} className="mt-4 space-y-3">
              <label className="block">
                <span className={labelClass}>
                  {eleven.connected ? "Replace API key" : "API key"}
                </span>
                <input
                  type="password"
                  value={elevenKey}
                  onChange={(event) => setElevenKey(event.target.value)}
                  autoComplete="off"
                  placeholder="xi-api-key…"
                  className={inputClass}
                  disabled={elevenSaving || elevenUpdating}
                />
              </label>

              {elevenError ? (
                <p
                  role="alert"
                  className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  <IconWarning />
                  {elevenError}
                </p>
              ) : null}
              {elevenSaved ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  ElevenLabs key validated and saved.
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className={primaryButtonClass}
                  disabled={
                    elevenSaving || elevenUpdating || !elevenKey.trim()
                  }
                >
                  {elevenSaving ? "Validating…" : "Save & validate key"}
                </button>
                {eleven.connected ? (
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => void disconnectEleven()}
                    disabled={elevenSaving || elevenUpdating}
                  >
                    Disconnect
                  </button>
                ) : null}
              </div>
            </form>

            {eleven.connected ? (
              <div className="mt-5 space-y-4 border-t border-zinc-100 pt-4">
                <label className="block">
                  <span className={labelClass}>Voice</span>
                  <div className="flex items-stretch gap-2">
                    <select
                      value={eleven.voiceId}
                      onChange={(event) => {
                        stopPreview();
                        void updateElevenLabs({
                          elevenlabsVoiceId: event.target.value,
                        });
                      }}
                      disabled={
                        elevenUpdating || elevenSaving || voicesLoading
                      }
                      className={inputClass}
                    >
                      <option value="">
                        {voicesLoading ? "Loading voices…" : "Choose a voice…"}
                      </option>
                      {eleven.voiceId &&
                      !voicesLoading &&
                      !voices.some((voice) => voice.id === eleven.voiceId) ? (
                        <option value={eleven.voiceId}>
                          Saved voice ({eleven.voiceId})
                        </option>
                      ) : null}
                      {voices.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.name}
                          {voice.category ? ` · ${voice.category}` : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`${smallButtonClass} shrink-0`}
                      onClick={testVoice}
                      disabled={
                        !selectedVoice?.previewUrl ||
                        elevenUpdating ||
                        elevenSaving ||
                        voicesLoading
                      }
                      title={
                        selectedVoice?.previewUrl
                          ? "Play voice preview"
                          : "No preview available for this voice"
                      }
                    >
                      {previewing ? "Stop" : "Test"}
                    </button>
                  </div>
                </label>

                {voicesError ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                  >
                    {voicesError}
                  </p>
                ) : null}

                {!voicesLoading && voices.length === 0 && !voicesError ? (
                  <p className="text-xs text-zinc-500">
                    No voices found in this ElevenLabs account.
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-3">
                  <div>
                    <p className="text-xs font-semibold text-zinc-800">
                      Voice replies (TTS)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-4 text-zinc-500">
                      Convert normal AI text replies to audio with the selected
                      voice.
                    </p>
                  </div>
                  <VoiceSwitch
                    checked={eleven.ttsEnabled}
                    disabled={
                      !eleven.connected ||
                      !eleven.voiceId ||
                      elevenUpdating ||
                      elevenSaving
                    }
                    label="Voice replies (TTS)"
                    onChange={() =>
                      void updateElevenLabs({
                        elevenlabsTtsEnabled: !eleven.ttsEnabled,
                      })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-3">
                  <div>
                    <p className="text-xs font-semibold text-zinc-800">
                      Voice messages (STT)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-4 text-zinc-500">
                      Let visitors record voice messages, transcribed with
                      ElevenLabs.
                    </p>
                  </div>
                  <VoiceSwitch
                    checked={eleven.sttEnabled}
                    disabled={
                      !eleven.connected || elevenUpdating || elevenSaving
                    }
                    label="Voice messages (STT)"
                    onChange={() =>
                      void updateElevenLabs({
                        elevenlabsSttEnabled: !eleven.sttEnabled,
                      })
                    }
                  />
                </div>

                {!eleven.voiceId ? (
                  <p className="text-[11px] text-zinc-500">
                    Choose a voice to enable voice replies.
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
