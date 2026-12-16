import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  MAX_GREETING_DELAY_SECONDS,
  normalizeProactiveGreeting,
} from "@/lib/proactive-greeting";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ruleSchema = z.object({
  id: z.string().trim().max(64).optional(),
  match: z.enum(["contains", "equals"]),
  value: z
    .string()
    .trim()
    .min(1, "Enter a page URL or path for every rule.")
    .max(500, "That URL rule is too long."),
});

const schema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(500, "Keep the greeting under 500 characters."),
  delaySeconds: z.coerce
    .number()
    .int()
    .min(1, "The delay must be at least 1 second.")
    .max(
      MAX_GREETING_DELAY_SECONDS,
      `The delay can be at most ${MAX_GREETING_DELAY_SECONDS} seconds.`,
    ),
  urlRules: z.array(ruleSchema).max(20, "Use up to 20 page URL rules."),
});

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { proactiveGreeting: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  return NextResponse.json({
    proactiveGreeting: normalizeProactiveGreeting(bot.proactiveGreeting),
  });
}

export async function PATCH(request: Request, { params }: Params) {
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

  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);
  if (parsed.data.enabled && !parsed.data.message) {
    return jsonError("Write a greeting message before turning it on.", 400);
  }

  const proactiveGreeting = normalizeProactiveGreeting(parsed.data);

  await db.bot.update({
    where: { id: botId },
    data: {
      proactiveGreeting: proactiveGreeting as unknown as Prisma.InputJsonValue,
    },
  });

  return NextResponse.json({ proactiveGreeting });
}
