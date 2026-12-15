import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { discardDraft } from "@/lib/flows/flow-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

/**
 * POST /api/chatbots/:id/flows/:flowId/discard
 * Deletes the draft and returns the live version context.
 */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, flowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const context = await discardDraft(botId, flowId);
  if (!context) return jsonError("Flow not found", 404);

  return NextResponse.json({ ok: true, ...context });
}
