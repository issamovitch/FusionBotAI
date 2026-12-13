import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { duplicateWorkflow } from "@/lib/workflows/builder-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; workflowId: string }> };

/** Copies a workflow (inactive) so it can be edited safely. */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, workflowId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const workflow = await duplicateWorkflow(botId, workflowId);
  if (!workflow) return jsonError("Workflow not found", 404);

  return NextResponse.json({ ok: true, workflow }, { status: 201 });
}
