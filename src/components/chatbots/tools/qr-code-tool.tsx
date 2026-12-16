"use client";

import { useMemo, useState } from "react";

import {
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { encodeQr, QrTooLongError, qrSvgMarkup } from "@/lib/qr";
import { useOrigin } from "@/lib/use-origin";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const SIZE_OPTIONS = [128, 256, 384, 512] as const;
const MARGIN = 4;

type QrTarget = "widget" | "chatbot";

function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value.trim());
}

export function QrCodeTool({
  publicId,
  botName,
}: {
  publicId: string;
  botName: string;
}) {
  const origin = useOrigin();
  const [target, setTarget] = useState<QrTarget>("widget");
  const [size, setSize] = useState<number>(256);
  const [foreground, setForeground] = useState("#111827");
  const [background, setBackground] = useState("#ffffff");
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const validForeground = isHexColor(foreground) ? foreground.trim() : "#111827";
  const validBackground = isHexColor(background) ? background.trim() : "#ffffff";

  const result = useMemo(() => {
    const url = origin
      ? target === "widget"
        ? `${origin}/widget/${encodeURIComponent(publicId)}`
        : `${origin}/chatbot/${encodeURIComponent(publicId)}`
      : "";
    if (!url) {
      return { url: "", matrix: null as boolean[][] | null, svg: "", error: "" };
    }
    try {
      const matrix = encodeQr(url, "M");
      const svg = qrSvgMarkup(matrix, {
        size,
        foreground: validForeground,
        background: validBackground,
        margin: MARGIN,
      });
      return { url, matrix, svg, error: "" };
    } catch (error) {
      return {
        url,
        matrix: null as boolean[][] | null,
        svg: "",
        error:
          error instanceof QrTooLongError
            ? error.message
            : "Could not generate a QR code for this link.",
      };
    }
  }, [origin, target, publicId, size, validForeground, validBackground]);

  const filenameBase = `${target === "widget" ? "widget" : "chatbot"}-${publicId}-${size}`;

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadSvg() {
    if (!result.svg) return;
    setDownloadError(null);
    triggerDownload(
      new Blob([result.svg], { type: "image/svg+xml;charset=utf-8" }),
      `${filenameBase}.svg`,
    );
  }

  async function downloadPng() {
    if (!result.matrix) return;
    setDownloadError(null);
    const matrix = result.matrix;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) {
      setDownloadError("PNG download is not supported in this browser.");
      return;
    }

    context.fillStyle = validBackground;
    context.fillRect(0, 0, size, size);
    context.fillStyle = validForeground;
    const total = matrix.length + MARGIN * 2;
    const cell = size / total;
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix[y].length; x += 1) {
        if (!matrix[y][x]) continue;
        const x0 = Math.round((x + MARGIN) * cell);
        const y0 = Math.round((y + MARGIN) * cell);
        const x1 = Math.round((x + MARGIN + 1) * cell);
        const y1 = Math.round((y + MARGIN + 1) * cell);
        context.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
      setDownloadError("Could not create the PNG image.");
      return;
    }
    triggerDownload(blob, `${filenameBase}.png`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-5">
        <div>
          <span className={labelClass}>QR code opens</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                {
                  value: "widget",
                  title: "Widget page",
                  description: "A page with the chat bubble in the corner.",
                },
                {
                  value: "chatbot",
                  title: "Full-screen chatbot",
                  description: "Opens the conversation full screen.",
                },
              ] as const
            ).map((option) => {
              const active = target === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTarget(option.value)}
                  aria-pressed={active}
                  className={`rounded-xl border px-3.5 py-3 text-left transition ${
                    active
                      ? "border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/15"
                      : "border-zinc-300 bg-white hover:bg-zinc-50"
                  }`}
                >
                  <span className="block text-sm font-semibold text-zinc-800">
                    {option.title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-zinc-500">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="qr-size" className={labelClass}>
              Size
            </label>
            <select
              id="qr-size"
              value={size}
              onChange={(event) => setSize(Number(event.target.value))}
              className={inputClass}
            >
              {SIZE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} × {option} px
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className={labelClass}>Colors</span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                <input
                  type="color"
                  value={validForeground}
                  onChange={(event) => setForeground(event.target.value)}
                  aria-label="Foreground color"
                  className="h-9 w-11 cursor-pointer rounded-lg border border-zinc-300 bg-white p-1"
                />
                <input
                  value={foreground}
                  onChange={(event) => setForeground(event.target.value)}
                  aria-label="Foreground hex color"
                  maxLength={7}
                  className={`${inputClass} w-24 font-mono`}
                />
                <span>Dark</span>
              </label>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                <input
                  type="color"
                  value={validBackground}
                  onChange={(event) => setBackground(event.target.value)}
                  aria-label="Background color"
                  className="h-9 w-11 cursor-pointer rounded-lg border border-zinc-300 bg-white p-1"
                />
                <input
                  value={background}
                  onChange={(event) => setBackground(event.target.value)}
                  aria-label="Background hex color"
                  maxLength={7}
                  className={`${inputClass} w-24 font-mono`}
                />
                <span>Light</span>
              </label>
            </div>
            {(!isHexColor(foreground) || !isHexColor(background)) && (
              <p className="mt-1.5 text-[11px] text-amber-700">
                Use 6-digit hex colors like #111827. Invalid colors fall back to
                the defaults.
              </p>
            )}
          </div>
        </div>

        {result.url ? (
          <div>
            <span className={labelClass}>Link</span>
            <p className="break-all rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-600">
              {result.url}
            </p>
          </div>
        ) : null}

        {result.error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {result.error}
          </div>
        ) : null}
        {downloadError ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {downloadError}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4">
        <div className="flex h-64 w-64 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-white p-2">
          {result.svg ? (
            <div
              className="h-full w-full [&_svg]:h-full [&_svg]:w-full"
              // The SVG is generated locally from the validated matrix/colors.
              dangerouslySetInnerHTML={{ __html: result.svg }}
            />
          ) : (
            <span className="px-3 text-center text-xs text-zinc-400">
              {result.error || "Preparing preview…"}
            </span>
          )}
        </div>
        <p className="max-w-[240px] truncate text-center text-xs font-medium text-zinc-600">
          {botName}
        </p>
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            onClick={() => void downloadPng()}
            disabled={!result.matrix}
            className={primaryButtonClass}
          >
            Download PNG
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            disabled={!result.matrix}
            className={`${smallButtonClass} py-2`}
          >
            Download SVG
          </button>
        </div>
      </div>
    </div>
  );
}
