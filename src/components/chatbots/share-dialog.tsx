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

export type ShareDialogLink = {
  label: string;
  value: string;
  openHref?: string;
};

/** Shared "Code" / "Share" modal used by the chatbot and contact pages. */
export function ShareDialog({
  title,
  description,
  value,
  links,
  openHref,
  onClose,
}: {
  title: string;
  description: string;
  value?: string;
  links?: ShareDialogLink[];
  openHref?: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);

  async function copyText(text: string, key: string) {
    const markCopied = () => {
      setCopied(key);
      toastSuccess("Copied to clipboard.");
      window.setTimeout(
        () => setCopied((current) => (current === key ? null : current)),
        2000,
      );
    };

    try {
      await navigator.clipboard.writeText(text);
      markCopied();
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        markCopied();
      } catch {
        /* the text stays selectable if the clipboard is blocked */
      }
      document.body.removeChild(area);
    }
  }

  const items: ShareDialogLink[] =
    links && links.length > 0
      ? links
      : value !== undefined
        ? [{ label: "", value, openHref }]
        : [];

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
        {items.map((item, index) => {
          const key = `item-${index}`;
          const isCopied = copied === key;
          return (
            <div
              key={key}
              className={
                links && links.length > 0
                  ? "space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3"
                  : "space-y-4"
              }
            >
              {item.label ? (
                <p className="text-xs font-semibold text-zinc-700">
                  {item.label}
                </p>
              ) : null}
              <pre className="overflow-x-auto rounded-lg bg-zinc-950 px-4 py-3.5 text-xs leading-relaxed text-zinc-100">
                <code>{item.value}</code>
              </pre>

              <div className="flex flex-wrap justify-end gap-2">
                {item.openHref && (
                  <Link
                    href={item.openHref}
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
                  onClick={() => void copyText(item.value, key)}
                  className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
                >
                  {isCopied ? <IconCheck /> : <IconCopy />}
                  {isCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
