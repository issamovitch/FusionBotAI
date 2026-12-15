import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import {
  LinkPreviewError,
  getLinkPreview,
} from "@/lib/flows/link-preview";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/chatbots/:id/link-preview?url=…&refresh=1
 * Server-side Open Graph preview; cached for a week in LinkPreview.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const url = new URL(request.url).searchParams.get("url") ?? "";
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";

  try {
    const preview = await getLinkPreview(url, { refresh });
    return NextResponse.json({ preview });
  } catch (error) {
    if (error instanceof LinkPreviewError) {
      return jsonError(error.message, error.status);
    }
    console.error(
      "[flows/link-preview] Failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("Could not load a preview for that link.", 422);
  }
}
