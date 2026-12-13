import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { maybeCleanupWorkflowLogs } from "@/lib/workflows/runs";
import {
  TestChatError,
  loadTestHistory,
  runTestTurn,
  runTestWorkflowStart,
} from "@/lib/workflows/test-chat";
import { resetTestConversation } from "@/lib/workflows/store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Last messages of the bot's test conversation. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  void maybeCleanupWorkflowLogs();

  return NextResponse.json({ messages: await loadTestHistory(botId) });
}

/** Runs one test message through the real engine + this bot's AI settings. */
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

  const payload = (body ?? {}) as { message?: unknown; workflowId?: unknown };
  const workflowId =
    typeof payload.workflowId === "string" ? payload.workflowId.trim() : "";
  const message =
    typeof payload.message === "string" ? payload.message.trim() : "";

  // A "go to workflow" button starts a flow directly, without a message.
  if (!workflowId) {
    if (!message) return jsonError("Write a message first.", 400);
    if (message.length > 4000) {
      return jsonError("That message is too long (4000 characters max).", 400);
    }
  }

  void maybeCleanupWorkflowLogs();

  try {
    const result = workflowId
      ? await runTestWorkflowStart({ botId, workflowId })
      : await runTestTurn({ botId, message });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TestChatError) {
      return jsonError(error.message, error.status);
    }
    console.error(
      "[test-chat] Unexpected failure:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("The test chat failed. Check the server logs.", 500);
  }
}

/** Reset: a fresh test conversation (messages, runs and step logs). */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  await resetTestConversation(botId);
  return NextResponse.json({ ok: true });
}
