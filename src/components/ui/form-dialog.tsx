"use client";

import type { FormEvent, ReactNode } from "react";

import { Modal } from "@/components/ui/modal";
import { IconCheck, IconX } from "@/components/ui/icons";

/** Shared modal form shell: header, body, error and Cancel/Save footer. */
export function FormDialog({
  dialogId,
  title,
  subtitle,
  onClose,
  onSubmit,
  error,
  saving,
  submitLabel,
  savingLabel = "Saving…",
  submitIcon,
  children,
}: {
  dialogId: string;
  title: string;
  subtitle: ReactNode;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  error: string | null;
  saving: boolean;
  submitLabel: string;
  savingLabel?: string;
  submitIcon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Modal onClose={onClose} labelledBy={dialogId}>
      <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
        <div>
          <h2 id={dialogId} className="text-base font-semibold text-zinc-900">
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      <form onSubmit={onSubmit} className="space-y-4 px-5 py-5">
        {children}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
          >
            <IconX />
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {submitIcon ?? <IconCheck />}
            {saving ? savingLabel : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
