import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { firstIssue } from "@/lib/validation";
import { updateAttributeSchema } from "@/lib/workflows/builder-schema";
import {
  deleteAttribute,
  forceDeleteAttribute,
  updateAttribute,
} from "@/lib/workflows/builder-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; attributeId: string }> };

/** Renames an attribute or changes its type. The key stays stable. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, attributeId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = updateAttributeSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const attribute = await updateAttribute(botId, attributeId, parsed.data);
  if (!attribute) return jsonError("Attribute not found", 404);

  return NextResponse.json({ ok: true, attribute });
}

/**
 * Deletes an attribute. When a workflow still uses it the API answers 409 with
 * the workflow names; `?force=1` deletes anyway and strips the stored values
 * from every contact of this bot.
 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, attributeId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const force = new URL(request.url).searchParams.get("force") === "1";

  if (force) {
    const deleted = await forceDeleteAttribute(botId, attributeId);
    if (!deleted) return jsonError("Attribute not found", 404);
    return NextResponse.json({ ok: true });
  }

  const result = await deleteAttribute(botId, attributeId);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: "This attribute is used by workflows.",
        usedBy: result.usedBy,
      },
      { status: 409 },
    );
  }

  return NextResponse.json({ ok: true });
}
