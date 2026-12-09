"use client";

import { useEffect, useRef, useState } from "react";

import { IconChevronDown } from "@/components/ui/icons";

export type FlagOption = {
  value: string;
  label: string;
  /** ISO 3166-1 alpha-2 code used by flag-icons, e.g. "sa". */
  country: string;
};

/**
 * Custom select so each option can show a real flag image. Native
 * `<option>` elements cannot render images or background icons.
 */
export function FlagSelect({
  value,
  onChange,
  options,
  disabled = false,
  placeholder = "—",
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly FlagOption[];
  disabled?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selected = options.find((option) => option.value === value);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id={id}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-2.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-left text-sm text-zinc-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400 disabled:shadow-none"
      >
        {selected ? (
          <>
            <span className={`fi fi-${selected.country} rounded-sm`} />
            <span className="flex-1 truncate">{selected.label}</span>
          </>
        ) : (
          <span className="flex-1 truncate text-zinc-400">{placeholder}</span>
        )}
        <IconChevronDown />
      </button>

      {open && !disabled && (
        <ul
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg"
        >
          {options.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm transition hover:bg-zinc-100 ${
                  option.value === value
                    ? "bg-brand-50 font-medium text-brand-700"
                    : "text-zinc-700"
                }`}
              >
                <span className={`fi fi-${option.country} rounded-sm`} />
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
