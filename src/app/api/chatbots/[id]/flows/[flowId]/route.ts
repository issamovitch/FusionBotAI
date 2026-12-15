import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import {
  deleteFlow,
  getFlowContext,
  publishFlow,
} from "@/lib/flows/flow-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

/** The flow, its nodes, other AI triggers and the trigger cap. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, flowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const context = await getFlowContext(botId, flowId);
  if (!context) return jsonError("Flow not found", 404);

  return NextResponse.json(context);
}

/** Alias of Publish: validates the draft and copies it to live. */
export async function PATCH(_request: Request, { params }: Params) {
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
        ...(result.usedBy ? { usedBy: result.usedBy } : {}),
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

/**
 * Deletes a flow. When another flow or a button still points at it the API
 * answers 409 with the flow names; `?force=1` deletes anyway.
 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, flowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await deleteFlow(botId, flowId, force);

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.usedBy ? { usedBy: result.usedBy } : {}),
      },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true });
}
