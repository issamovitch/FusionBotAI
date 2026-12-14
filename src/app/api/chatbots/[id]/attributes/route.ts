import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { createContactAttributeSchema } from "@/lib/flows/schemas";
import { createContactAttribute } from "@/lib/flows/store";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Creates a custom attribute; the name must be unique for this bot. */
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

  const parsed = createContactAttributeSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const result = await createContactAttribute(botId, parsed.data);
  if (!result.ok) return jsonError(result.error, result.status);

  return NextResponse.json({ ok: true, attribute: result.value }, { status: 201 });
}
