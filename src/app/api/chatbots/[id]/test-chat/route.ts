import { NextResponse } from "next/server";
import { z } from "zod";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import {
  flowButtonActionSchema,
  flowClickSaveSchema,
} from "@/lib/flows/message-payload";
import {
  TestChatError,
  loadTestHistory,
  resetTestConversation,
  runTestClick,
  runTestTurn,
} from "@/lib/flows/test-chat";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const clickSchema = z.object({
  label: z.string().trim().min(1).max(80),
  action: flowButtonActionSchema,
  save: flowClickSaveSchema.optional(),
});

const turnSchema = z.union([
  z.object({ message: z.string().trim().min(1).max(4_000) }),
  z.object({ click: clickSchema }),
]);

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  return NextResponse.json({ messages: await loadTestHistory(botId) });
}

/** Runs one test message or one button click on the test contact. */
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

  const parsed = turnSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  try {
    const result =
      "click" in parsed.data
        ? await runTestClick(botId, parsed.data.click)
        : await runTestTurn(botId, parsed.data.message);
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

/** Reset: a fresh test conversation. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  await resetTestConversation(botId);
  return NextResponse.json({ ok: true });
}
