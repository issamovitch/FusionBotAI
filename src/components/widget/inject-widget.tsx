"use client";

import { useEffect } from "react";

/** Loads the public `/widget.js` embed script on a Next.js page. */
export function InjectWidget({ botId }: { botId: string }) {
  useEffect(() => {
    const existing = Array.from(document.scripts).some(
      (script) => script.getAttribute("data-bot") === botId,
    );
    if (existing) return;

    const script = document.createElement("script");
    script.src = "/widget.js";
    script.async = true;
    script.setAttribute("data-bot", botId);
    document.body.appendChild(script);
  }, [botId]);

  return null;
}
