import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

const SEGMENT_BOT = /^[A-Za-z0-9_-]{1,64}$/;
const SEGMENT_FILE = /^[A-Za-z0-9._-]{1,160}$/;

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  pdf: "application/pdf",
  zip: "application/zip",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  rtf: "application/rtf",
};

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

/**
 * GET /uploads/<botId>/<file>
 *
 * Files are written after the build, so `next start` cannot serve them from
 * the public manifest. This route streams them from disk with a strict allow
 * list (no path traversal, no active document types) and nosniff.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<unknown> },
) {
  const resolved = (await params) as { path?: unknown };
  const segments = Array.isArray(resolved.path)
    ? resolved.path.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (
    segments.length !== 2 ||
    !SEGMENT_BOT.test(segments[0]) ||
    !SEGMENT_FILE.test(segments[1]) ||
    segments[1].includes("..")
  ) {
    return new Response("Not found", { status: 404 });
  }

  const extension = segments[1].split(".").pop()?.toLowerCase() ?? "";
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return new Response("Not found", { status: 404 });

  const filePath = path.join(UPLOAD_ROOT, segments[0], segments[1]);
  if (!filePath.startsWith(`${UPLOAD_ROOT}${path.sep}`)) {
    return new Response("Not found", { status: 404 });
  }

  let size: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");
    size = info.size;
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const stream = Readable.toWeb(
    createReadStream(filePath),
  ) as unknown as ReadableStream;

  return new Response(stream, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
