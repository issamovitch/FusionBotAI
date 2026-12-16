"use client";

import { useEffect, useRef, useState } from "react";

function validDuration(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const safe = Math.floor(seconds);
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(safe % 60).padStart(2, "0")}`;
}

/**
 * Small custom audio player used everywhere a voice/audio message is shown.
 *
 * Chrome reports `Infinity`/`NaN` for the duration of MediaRecorder WebM files
 * until the element is seeked, so known durations come from the message
 * payload (measured while recording) and older messages are probed by seeking
 * far ahead once to let the browser compute the real duration.
 */
type AudioPlayerProps = {
  src: string;
  /** Duration in seconds stored with the message, when known. */
  duration?: number | null;
  autoPlay?: boolean;
  className?: string;
};

/**
 * Remounts the player when the source or its stored duration changes, so the
 * internal playback state always starts clean without an effect reset.
 */
export function AudioPlayer(props: AudioPlayerProps) {
  return (
    <AudioPlayerInner
      key={`${props.src}\u0000${props.duration ?? ""}`}
      {...props}
    />
  );
}

function AudioPlayerInner({
  src,
  duration,
  autoPlay = false,
  className = "",
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const probeAttemptedRef = useRef(false);
  const probingRef = useRef(false);
  const [total, setTotal] = useState<number | null>(() =>
    validDuration(duration),
  );
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const knownDuration = validDuration(duration);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const applyFiniteDuration = (): boolean => {
      const value = audio.duration;
      if (!Number.isFinite(value) || value <= 0) return false;
      setTotal(value);
      if (probingRef.current) {
        probingRef.current = false;
        try {
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        setCurrent(0);
      }
      return true;
    };

    const startProbe = () => {
      if (knownDuration !== null) return;
      if (probeAttemptedRef.current) return;
      if (applyFiniteDuration()) return;
      const value = audio.duration;
      if (Number.isFinite(value) && value > 0) return;
      probeAttemptedRef.current = true;
      probingRef.current = true;
      try {
        // Forces Chrome to scan a WebM without a duration header.
        audio.currentTime = 1e101;
      } catch {
        probingRef.current = false;
      }
    };

    const onLoadedMetadata = () => {
      if (!applyFiniteDuration()) startProbe();
    };
    const onDurationChange = () => {
      if (!applyFiniteDuration()) startProbe();
    };
    const onTimeUpdate = () => {
      if (probingRef.current) {
        applyFiniteDuration();
        return;
      }
      setCurrent(Number.isFinite(audio.currentTime) ? audio.currentTime : 0);
    };
    const onSeeked = () => {
      if (!probingRef.current) return;
      if (applyFiniteDuration()) return;
      probingRef.current = false;
      probeAttemptedRef.current = true;
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      setCurrent(0);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnded = () => {
      setPlaying(false);
      setCurrent(0);
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
    };
    const onError = () => {
      probingRef.current = false;
    };

    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("durationchange", onDurationChange);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("seeked", onSeeked);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    if (audio.readyState >= 1) {
      if (!applyFiniteDuration()) startProbe();
    }

    return () => {
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("durationchange", onDurationChange);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("seeked", onSeeked);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [src, knownDuration]);

  useEffect(() => {
    if (!autoPlay) return;
    const audio = audioRef.current;
    if (!audio) return;
    const attempt = audio.play();
    if (attempt) attempt.catch(() => undefined);
  }, [autoPlay, src]);

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (probingRef.current) {
      probingRef.current = false;
      probeAttemptedRef.current = true;
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      setCurrent(0);
    }
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setPlaying(false);
      }
    } else {
      audio.pause();
    }
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio) return;
    probingRef.current = false;
    probeAttemptedRef.current = true;
    try {
      audio.currentTime = value;
      setCurrent(value);
    } catch {
      /* ignore */
    }
  }

  const max = total ?? 0;

  return (
    <div
      className={`fb-audio flex w-full items-center gap-2 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-zinc-700 ${className}`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        autoPlay={autoPlay}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={playing ? "Pause audio" : "Play audio"}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white transition hover:brightness-110"
      >
        {playing ? (
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M7 4.5v15l12-7.5-12-7.5Z" />
          </svg>
        )}
      </button>
      <input
        type="range"
        min={0}
        max={max}
        step={0.01}
        value={max > 0 ? Math.min(current, max) : 0}
        onChange={(event) => seek(Number(event.target.value))}
        disabled={max <= 0}
        aria-label="Audio position"
        className="h-1 min-w-0 flex-1 cursor-pointer accent-zinc-900 disabled:cursor-default"
      />
      <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums opacity-70">
        {formatAudioTime(current)} /{" "}
        {total !== null ? formatAudioTime(total) : "--:--"}
      </span>
    </div>
  );
}
