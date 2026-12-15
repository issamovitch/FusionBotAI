import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { setFlowActive } from "@/lib/flows/flow-store";
import { setFlowActiveSchema } from "@/lib/flows/schemas";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

/**
 * PATCH /api/chatbots/:id/flows/:flowId/active
 * Active is not part of the draft: toggling applies immediately to live.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, flowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = setFlowActiveSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const result = await setFlowActive(botId, flowId, parsed.data.active);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.issues ? { issues: result.issues } : {}),
      },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, active: result.active });
}
