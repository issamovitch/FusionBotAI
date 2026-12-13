import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { getRun } from "@/lib/workflows/runs";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; runId: string }> };

/** One run with its step-by-step timeline. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, runId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const detail = await getRun(botId, runId);
  if (!detail) return jsonError("Run not found", 404);

  return NextResponse.json(detail);
}
