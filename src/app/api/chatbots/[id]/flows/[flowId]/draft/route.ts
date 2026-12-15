import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { saveDraft } from "@/lib/flows/flow-store";
import { saveFlowDraftSchema } from "@/lib/flows/schemas";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

/**
 * PUT /api/chatbots/:id/flows/:flowId/draft
 * Debounced builder autosave. Saves the working copy only; live stays as-is.
 */
export async function PUT(request: Request, { params }: Params) {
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

  const parsed = saveFlowDraftSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const result = await saveDraft(botId, flowId, parsed.data);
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
    hasUnpublishedChanges: result.hasUnpublishedChanges,
    draftSavedAt: result.draftSavedAt,
  });
}
