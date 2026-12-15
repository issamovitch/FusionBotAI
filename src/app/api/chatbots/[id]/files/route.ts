import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import {
  UploadError,
  deleteBotUpload,
  listBotUploads,
} from "@/lib/flows/uploads";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET /api/chatbots/:id/files — every file uploaded for this chatbot. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  try {
    const files = await listBotUploads(botId);
    return NextResponse.json({ files });
  } catch (error) {
    console.error(
      "[flows/files] Listing failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("Could not load files.", 500);
  }
}

/** DELETE /api/chatbots/:id/files  body: { name } */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }
  const name =
    body && typeof body === "object" && "name" in body
      ? (body as { name?: unknown }).name
      : null;
  if (typeof name !== "string" || !name.trim()) {
    return jsonError("Choose a file to delete.", 400);
  }

  try {
    const deleted = await deleteBotUpload(botId, name);
    if (!deleted) return jsonError("File not found.", 404);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof UploadError) {
      return jsonError(error.message, error.status);
    }
    console.error(
      "[flows/files] Delete failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("Could not delete the file.", 500);
  }
}
