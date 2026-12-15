import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { createFlow, listFlows } from "@/lib/flows/flow-store";
import { createFlowSchema } from "@/lib/flows/schemas";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Flows of one chatbot, newest edit first. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  return NextResponse.json({ flows: await listFlows(botId) });
}

/** Creates an empty flow (live immediately once it has nodes and a trigger). */
export async function POST(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = createFlowSchema.safeParse(body ?? {});
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const context = await createFlow(botId, parsed.data.name);
  return NextResponse.json({ ok: true, flow: context.flow }, { status: 201 });
}
