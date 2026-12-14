import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { updateBotVariableSchema } from "@/lib/flows/schemas";
import { deleteBotVariable, updateBotVariable } from "@/lib/flows/store";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; variableId: string }> };

/** Edits a bot variable's value or display name. The placeholder key stays. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, variableId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = updateBotVariableSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const result = await updateBotVariable(botId, variableId, parsed.data);
  if (!result.ok) return jsonError(result.error, result.status);

  return NextResponse.json({ ok: true, variable: result.value });
}

/**
 * Deletes a bot variable. When a flow still uses it the API answers 409 with
 * the flow names; `?force=1` deletes anyway.
 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, variableId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await deleteBotVariable(botId, variableId, force);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, ...(result.usedBy ? { usedBy: result.usedBy } : {}) },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true });
}
