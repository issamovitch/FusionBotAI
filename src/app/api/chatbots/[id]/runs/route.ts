import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { listRuns, maybeCleanupWorkflowLogs } from "@/lib/workflows/runs";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Run logs of one chatbot, newest first (test-chat runs are excluded). */
export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  void maybeCleanupWorkflowLogs();

  const url = new URL(request.url);
  const runs = await listRuns(botId, {
    workflowId: url.searchParams.get("workflowId") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
  });

  return NextResponse.json({ runs });
}
