import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { publishFlow } from "@/lib/flows/flow-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

/**
 * POST /api/chatbots/:id/flows/:flowId/publish
 * Runs the existing validation and copies the draft to the live flow.
 */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, flowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const result = await publishFlow(botId, flowId);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.issues ? { issues: result.issues } : {}),
      },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    ...result.context,
    warnings: result.warnings,
  });
}
