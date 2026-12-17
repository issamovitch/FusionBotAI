"use client";

import { useState } from "react";

/** Small dismissible banner shown above the proxied Magic Link preview. */
export function DemoPreviewBanner({
  site,
  botName,
}: {
  site: string;
  botName: string;
}) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-40 flex items-start justify-between gap-3 border-b border-zinc-200 bg-white/95 px-4 py-2 text-xs leading-snug text-zinc-700 shadow-sm backdrop-blur"
    >
      <p className="min-w-0">
        Demo preview of <span className="font-semibold text-zinc-900">{site}</span>{" "}
        with <span className="font-semibold text-zinc-900">{botName}</span>. Some
        parts of the site may not work in preview.
      </p>
      <button
        type="button"
        onClick={() => setVisible(false)}
        aria-label="Dismiss preview notice"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-200 hover:text-zinc-800"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 6l12 12M18 6 6 18"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
