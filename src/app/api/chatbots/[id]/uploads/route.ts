import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { maxUploadBytes } from "@/lib/flows/config";
import {
  UploadError,
  parseUploadKind,
  saveUpload,
} from "@/lib/flows/uploads";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** The configured size cap, so the builder can show it next to the picker. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const maxBytes = maxUploadBytes();
  return NextResponse.json({
    maxBytes,
    maxMb: Math.round(maxBytes / (1024 * 1024)),
  });
}

/** POST multipart { file, kind } -> a stable URL under /uploads/<botId>/. */
export async function POST(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const limit = maxUploadBytes();
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > limit + 1024 * 1024) {
    return jsonError(
      `That file is too large (${Math.round(limit / (1024 * 1024))} MB max).`,
      413,
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Invalid upload request.", 400);
  }

  const kindValue = form.get("kind");
  const file = form.get("file");
  if (!file || typeof file === "string") {
    return jsonError("Choose a file to upload.", 400);
  }

  try {
    const kind = parseUploadKind(kindValue);
    const upload = await saveUpload(botId, kind, file);
    return NextResponse.json({ ok: true, upload }, { status: 201 });
  } catch (error) {
    if (error instanceof UploadError) {
      return jsonError(error.message, error.status);
    }
    console.error(
      "[flows/uploads] Upload failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("The upload failed. Please try again.", 500);
  }
}
