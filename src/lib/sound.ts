/** Short notification tone played when an incoming message arrives. */
const MESSAGE_SOUND = "/messenger.mp3";
const MESSAGE_VOLUME = 0.5;

let audio: HTMLAudioElement | null = null;

function player(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audio) {
    audio = new Audio(MESSAGE_SOUND);
    audio.preload = "auto";
    audio.volume = MESSAGE_VOLUME;
  }
  return audio;
}

/**
 * Best-effort playback. Browsers may block audio until the user has interacted
 * with the page, so failures are ignored silently.
 */
export function playMessageSound(): void {
  const element = player();
  if (!element) return;
  try {
    element.currentTime = 0;
    void element.play().catch(() => {
      /* autoplay blocked */
    });
  } catch {
    /* media not supported */
  }
}
