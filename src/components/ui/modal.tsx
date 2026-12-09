"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};

type Props = {
  onClose: () => void;
  labelledBy: string;
  widthClass?: string;
  children: ReactNode;
};

/**
 * Full-page modal. Rendered in a portal on `document.body` so it covers the
 * sidebar and topbar too, regardless of transformed page containers.
 */
export function Modal({
  onClose,
  labelledBy,
  widthClass = "max-w-lg",
  children,
}: Props) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-zinc-950/50 p-4 backdrop-blur-sm sm:items-center"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`my-6 w-full ${widthClass} rounded-2xl border border-zinc-200 bg-white shadow-xl`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
