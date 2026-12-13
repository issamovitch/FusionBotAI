import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { firstIssue } from "@/lib/validation";
import { createWorkflowSchema } from "@/lib/workflows/builder-schema";
import { createWorkflow, listWorkflows } from "@/lib/workflows/builder-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Workflows of one chatbot. Admin: any bot. Agency: only its own. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  return NextResponse.json({ workflows: await listWorkflows(botId) });
}

export async function POST(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = createWorkflowSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const workflow = await createWorkflow(botId, parsed.data);
  return NextResponse.json({ ok: true, workflow }, { status: 201 });
}
