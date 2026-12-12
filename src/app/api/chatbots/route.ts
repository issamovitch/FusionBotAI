import { randomBytes } from "node:crypto";

import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { DEFAULT_AI_ACCESS, defaultAiSelection } from "@/lib/ai/models";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { chatbotSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** Admin sees every chatbot; an agency sees only its own. */
export async function GET() {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const chatbots = await db.bot.findMany({
    where:
      auth.user.role === "agency" ? { agencyId: auth.user.id } : undefined,
    orderBy: { createdAt: "desc" },
    select: CHATBOT_SELECT,
  });

  return NextResponse.json({ chatbots: chatbots.map(toChatbotRow) });
}

/** Creates a chatbot. Admins pick the owner; agencies own what they create. */
export async function POST(request: Request) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;
  const user = auth.user;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = chatbotSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  let agencyId = user.id;

  if (user.role === "admin") {
    if (!parsed.data.agencyId) {
      return jsonError("Select a user for this chatbot.", 400);
    }

    const agency = await db.user.findFirst({
      where: { id: parsed.data.agencyId, role: "agency" },
      select: { id: true },
    });
    if (!agency) return jsonError("That user does not exist.", 400);

    agencyId = agency.id;
  }

  const defaultAi = defaultAiSelection();

  const chatbot = await db.bot.create({
    data: {
      agencyId,
      name: parsed.data.name,
      systemPrompt: parsed.data.description || null,
      publicId: randomBytes(9).toString("base64url"),
      status: "ready",
      aiAccess: DEFAULT_AI_ACCESS,
      aiProvider: defaultAi.provider,
      model: defaultAi.model,
    },
    select: CHATBOT_SELECT,
  });

  return NextResponse.json(
    { ok: true, chatbot: toChatbotRow(chatbot) },
    { status: 201 },
  );
}
