import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import {
  DEFAULT_GIPHY_QUERY,
  GIPHY_RESULT_LIMIT,
} from "@/lib/flows/giphy";
import { GiphyError, searchGiphy } from "@/lib/giphy";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/chatbots/:id/giphy?q=…&offset=…
 * Server-side Giphy Search API proxy for the GIF node picker. An empty query
 * returns the default search results; offset pages through the batches.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const searchParams = new URL(request.url).searchParams;
  const rawQuery = searchParams.get("q") ?? "";
  const query = rawQuery.trim().slice(0, 100) || DEFAULT_GIPHY_QUERY;
  const parsedOffset = Number.parseInt(searchParams.get("offset") ?? "0", 10);
  const offset =
    Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;

  try {
    const page = await searchGiphy(query, offset);
    return NextResponse.json({ query, limit: GIPHY_RESULT_LIMIT, ...page });
  } catch (error) {
    if (error instanceof GiphyError) {
      return jsonError(error.message, error.status);
    }
    console.error(
      "[flows/giphy] Search failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("Giphy search failed. Please try again.", 502);
  }
}
