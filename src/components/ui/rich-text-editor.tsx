"use client";

import {
  useRef,
  useState,
  type ClipboardEvent,
  type ReactNode,
} from "react";

/** Strip tags to count visible characters, matching the on-screen text. */
function countText(html: string): number {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .length;
}

const toolbarButton =
  "flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900";

export function RichTextEditor({
  initialHtml,
  maxLength = 300000,
  onChange,
}: {
  initialHtml: string;
  maxLength?: number;
  onChange?: (html: string) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const lastGood = useRef(initialHtml);
  const [initialHtmlValue] = useState(initialHtml);
  const [length, setLength] = useState(() => countText(initialHtml));

  function saveSelection() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editorRef.current?.contains(range.commonAncestorContainer)) {
      savedRange.current = range.cloneRange();
    }
  }

  function restoreSelection() {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const range = savedRange.current;
    if (!range) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function syncLength() {
    const editor = editorRef.current;
    if (!editor) return;
    const text = editor.innerText ?? "";
    if (text.length > maxLength) {
      editor.innerHTML = lastGood.current;
      setLength(countText(lastGood.current));
      return;
    }
    lastGood.current = editor.innerHTML;
    setLength(text.length);
    onChange?.(editor.innerHTML);
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    document.execCommand("insertText", false, text);
    saveSelection();
    syncLength();
  }

  function exec(command: string, value?: string) {
    restoreSelection();
    document.execCommand(command, false, value);
    saveSelection();
    syncLength();
  }

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-sm transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-zinc-200 bg-zinc-50/70 px-2 py-1.5">
        <ToolbarButton label="Undo" onClick={() => exec("undo")}>
          <path
            d="M9 8H5V4M5.5 8a7 7 0 1 1 13 8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>
        <ToolbarButton label="Redo" onClick={() => exec("redo")}>
          <path
            d="M15 8h4V4M18.5 8a7 7 0 1 0-13 8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>

        <Divider />

        <ToolbarButton label="Bold" onClick={() => exec("bold")}>
          <path
            d="M7 5h6a3 3 0 0 1 0 6H7V5Zm0 6h7a3.5 3.5 0 0 1 0 7H7v-7Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </ToolbarButton>
        <ToolbarButton label="Italic" onClick={() => exec("italic")}>
          <path
            d="M15 5h-4M13 19H9m5-14-3 14"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </ToolbarButton>
        <ToolbarButton label="Underline" onClick={() => exec("underline")}>
          <path
            d="M7 4v7a5 5 0 0 0 10 0V4M6 20h12"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </ToolbarButton>
        <ToolbarButton
          label="Strikethrough"
          onClick={() => exec("strikeThrough")}
        >
          <path
            d="M6 12h12M9 8a3 3 0 0 1 6 0M9 16a3 3 0 0 0 6 0"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </ToolbarButton>
        <ToolbarButton
          label="Superscript"
          onClick={() => exec("superscript")}
        >
          <path
            d="M6 6l7 11M13 6 6 17"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M16.5 5.5h3l-3 4h3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>
        <ToolbarButton label="Subscript" onClick={() => exec("subscript")}>
          <path
            d="M6 6l7 11M13 6 6 17"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M16.5 15.5h3l-3 4h3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>

        <Divider />

        <ToolbarButton
          label="Bulleted list"
          onClick={() => exec("insertUnorderedList")}
        >
          <path
            d="M9 6h10M9 12h10M9 18h10"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle cx="5" cy="6" r="1.2" fill="currentColor" />
          <circle cx="5" cy="12" r="1.2" fill="currentColor" />
          <circle cx="5" cy="18" r="1.2" fill="currentColor" />
        </ToolbarButton>
        <ToolbarButton
          label="Numbered list"
          onClick={() => exec("insertOrderedList")}
        >
          <path
            d="M9 6h10M9 12h10M9 18h10"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M4 5h1.5v3M4 8h3M4 13h3l-3 3h3M4 17h3v3H4"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>
        <ToolbarButton
          label="Quote"
          onClick={() => exec("formatBlock", "blockquote")}
        >
          <path
            d="M6 7h5v5H7l-1 4M14 7h5v5h-4l-1 4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </ToolbarButton>

        <Divider />

        <select
          aria-label="Block type"
          onChange={(event) => {
            exec("formatBlock", event.target.value);
            event.target.value = "p";
          }}
          defaultValue="p"
          className="mx-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-600 shadow-sm outline-none transition focus:border-brand-500"
        >
          <option value="p">Block type</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="p">Paragraph</option>
          <option value="pre">Code block</option>
        </select>

        <Divider />

        <ToolbarButton
          label="Divider"
          onClick={() => exec("insertHorizontalRule")}
        >
          <path d="M5 12h14" stroke="currentColor" strokeWidth="1.8" />
        </ToolbarButton>
        <ToolbarButton
          label="Link"
          onClick={() => {
            const url = window.prompt("Link URL", "https://");
            if (url) exec("createLink", url);
          }}
        >
          <path
            d="M10 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1.5 1.5M14 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1.5-1.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </ToolbarButton>
      </div>

      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="System instructions"
          onInput={syncLength}
          onPaste={handlePaste}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onBlur={saveSelection}
          dangerouslySetInnerHTML={{ __html: initialHtmlValue }}
          className="min-h-[320px] max-h-[520px] overflow-y-auto px-4 py-3 pb-10 text-sm leading-relaxed text-zinc-800 outline-none [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-3 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:rounded [&_pre]:bg-zinc-100 [&_pre]:p-2 [&_pre]:font-mono [&_ul]:list-disc [&_ul]:pl-5"
        />
        <span className="pointer-events-none absolute bottom-2 right-4 text-xs text-zinc-400">
          char: {length}/{maxLength}
        </span>
      </div>
    </div>
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={toolbarButton}
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {children}
      </svg>
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-zinc-300" aria-hidden="true" />;
}
