"use client";

import Link from "next/link";
import { useState } from "react";

import { Modal } from "@/components/ui/modal";
import {
  IconCheck,
  IconCopy,
  IconExternal,
  IconX,
} from "@/components/ui/icons";
import { toastSuccess } from "@/lib/toast";

/** Shared "Code" / "Share" modal used by the chatbot and contact pages. */
export function ShareDialog({
  title,
  description,
  value,
  openHref,
  onClose,
}: {
  title: string;
  description: string;
  value: string;
  openHref?: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toastSuccess("Copied to clipboard.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        toastSuccess("Copied to clipboard.");
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        /* the code stays selectable if the clipboard is blocked */
      }
      document.body.removeChild(area);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="chatbot-snippet-title" widthClass="max-w-xl">
      <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
        <div>
          <h2
            id="chatbot-snippet-title"
            className="text-base font-semibold text-zinc-900"
          >
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-zinc-500">{description}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
        >
          <IconX />
        </button>
      </div>

      <div className="space-y-4 px-5 py-5">
        <pre className="overflow-x-auto rounded-lg bg-zinc-950 px-4 py-3.5 text-xs leading-relaxed text-zinc-100">
          <code>{value}</code>
        </pre>

        <div className="flex flex-wrap justify-end gap-2">
          {openHref && (
            <Link
              href={openHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 no-underline shadow-sm transition hover:bg-zinc-50"
            >
              <IconExternal />
              Open page
            </Link>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            {copied ? <IconCheck /> : <IconCopy />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
