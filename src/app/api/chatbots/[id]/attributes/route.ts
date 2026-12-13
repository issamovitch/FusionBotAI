import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { contactAttributeSchema, firstIssue } from "@/lib/validation";
import { createAttribute } from "@/lib/workflows/builder-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ATTRIBUTE_SELECT = {
  id: true,
  name: true,
  key: true,
  type: true,
} as const;

/** Custom contact attributes defined for this chatbot. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const attributes = await db.contactAttribute.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: ATTRIBUTE_SELECT,
  });

  return NextResponse.json({ attributes });
}

/** Creates a new attribute, e.g. "Company" → key "company". */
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

  const parsed = contactAttributeSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const attribute = await createAttribute(botId, parsed.data);

  return NextResponse.json({ ok: true, attribute }, { status: 201 });
}
