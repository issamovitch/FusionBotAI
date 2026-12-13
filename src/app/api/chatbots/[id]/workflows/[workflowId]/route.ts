import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { firstIssue } from "@/lib/validation";
import {
  patchWorkflowSchema,
  saveWorkflowSchema,
} from "@/lib/workflows/builder-schema";
import {
  deleteWorkflow,
  getWorkflowDetail,
  listAttributes,
  listSiblings,
  listWorkflows,
  saveWorkflow,
  updateWorkflowSettings,
} from "@/lib/workflows/builder-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; workflowId: string }> };

async function loadContext(botId: string, workflowId: string) {
  const workflow = await getWorkflowDetail(botId, workflowId);
  if (!workflow) return null;

  const [workflows, siblings, attributes] = await Promise.all([
    listWorkflows(botId),
    listSiblings(botId, workflowId),
    listAttributes(botId),
  ]);

  return { workflow, workflows, siblings, attributes };
}

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, workflowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const context = await loadContext(botId, workflowId);
  if (!context) return jsonError("Workflow not found", 404);

  return NextResponse.json(context);
}

/**
 * Saves the flow (settings + full graph). The flow is validated first and
 * nothing is written when it has errors; saving makes it live immediately.
 * A payload with only settings (no `steps`) still updates settings.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, workflowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const hasSteps =
    typeof body === "object" && body !== null && "steps" in body;

  if (hasSteps) {
    const parsed = saveWorkflowSchema.safeParse(body);
    if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

    const result = await saveWorkflow(botId, workflowId, parsed.data);
    if (!result) return jsonError("Workflow not found", 404);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, issues: result.issues },
        { status: 400 },
      );
    }

    const [workflows, siblings, attributes] = await Promise.all([
      listWorkflows(botId),
      listSiblings(botId, workflowId),
      listAttributes(botId),
    ]);

    return NextResponse.json({
      ok: true,
      workflow: result.detail,
      workflows,
      siblings,
      attributes,
    });
  }

  const parsed = patchWorkflowSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  // `steps` is only handled above; keep it out of the settings update.
  const { steps: _steps, ...patch } = parsed.data;
  void _steps;

  const workflow = await updateWorkflowSettings(botId, workflowId, patch);
  if (!workflow) return jsonError("Workflow not found", 404);

  return NextResponse.json({ ok: true, workflow });
}

export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, workflowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const deleted = await deleteWorkflow(botId, workflowId);
  if (!deleted) return jsonError("Workflow not found", 404);

  return NextResponse.json({ ok: true });
}
