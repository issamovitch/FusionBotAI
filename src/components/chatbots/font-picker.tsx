"use client";

import { useEffect, useId, useRef, useState } from "react";

import { IconCheck, IconChevronDown } from "@/components/ui/icons";
import {
  WIDGET_FONT_GROUPS,
  WIDGET_FONT_OPTIONS,
  allFontFaceCss,
  fontsInGroup,
  getWidgetFontOption,
  type WidgetFont,
} from "@/lib/widget-fonts";

/**
 * Accessible custom font dropdown. Each option renders in its own self-hosted
 * font; the browser only downloads a face once its option is shown.
 */
export function FontPicker({
  value,
  onChange,
}: {
  value: WidgetFont;
  onChange: (value: WidgetFont) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      WIDGET_FONT_OPTIONS.findIndex((option) => option.value === value),
    ),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selected = getWidgetFontOption(value);
  const lastIndex = WIDGET_FONT_OPTIONS.length - 1;

  const optionId = (index: number) => `${listId}-option-${index}`;

  function openList(index?: number) {
    const current = WIDGET_FONT_OPTIONS.findIndex(
      (option) => option.value === value,
    );
    setActiveIndex(
      index ?? (current >= 0 ? current : 0),
    );
    setOpen(true);
  }

  function selectIndex(index: number) {
    const option = WIDGET_FONT_OPTIONS[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    document
      .getElementById(optionId(activeIndex))
      ?.scrollIntoView({ block: "nearest" });
    // optionId is derived from the stable listId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, listId]);

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const current = Math.max(
          0,
          WIDGET_FONT_OPTIONS.findIndex((option) => option.value === value),
        );
        openList(
          event.key === "ArrowUp" ? Math.max(0, current - 1) : current,
        );
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openList();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((index) => Math.min(lastIndex, index + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((index) => Math.max(0, index - 1));
        break;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        event.preventDefault();
        setActiveIndex(lastIndex);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        selectIndex(activeIndex);
        break;
      case "Escape":
        event.preventDefault();
        setOpen(false);
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <style>{allFontFaceCss()}</style>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label="Font"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(activeIndex) : undefined}
        onClick={() => {
          if (open) setOpen(false);
          else openList();
        }}
        onKeyDown={onKeyDown}
        style={{ fontFamily: selected.stack }}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-left text-sm text-zinc-900 shadow-sm outline-none transition hover:bg-zinc-50 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
      >
        <span className="truncate">{selected.label}</span>
        <IconChevronDown />
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Fonts"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-lg border border-zinc-300 bg-white p-1 shadow-xl ring-1 ring-black/5"
        >
          {WIDGET_FONT_GROUPS.map((group) => {
            const groupOptions = fontsInGroup(group.value);
            if (groupOptions.length === 0) return null;
            const groupLabelId = `${listId}-group-${group.value}`;
            return (
              <div
                key={group.value}
                role="group"
                aria-labelledby={groupLabelId}
              >
                <div
                  id={groupLabelId}
                  className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400"
                >
                  {group.label}
                </div>
                {groupOptions.map((option) => {
                  const index = WIDGET_FONT_OPTIONS.findIndex(
                    (entry) => entry.value === option.value,
                  );
                  const isSelected = option.value === value;
                  const isActive = index === activeIndex;
                  return (
                    <div
                      key={option.value}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectIndex(index)}
                      style={{ fontFamily: option.stack }}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-sm transition ${
                        isActive
                          ? "bg-brand-50 text-zinc-900"
                          : "text-zinc-700"
                      } ${isSelected ? "font-semibold" : ""}`}
                    >
                      <span className="truncate">{option.label}</span>
                      {isSelected ? <IconCheck /> : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
