import { NextResponse } from "next/server";
import { z } from "zod";

import {
  MAX_ALLOWED_DOMAINS,
  normalizeAllowedDomains,
  normalizeDomainEntry,
} from "@/lib/allowed-domains";
import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const schema = z.object({
  domains: z
    .array(z.string().trim().max(300))
    .max(MAX_ALLOWED_DOMAINS, `You can add up to ${MAX_ALLOWED_DOMAINS} domains.`),
});

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { allowedDomains: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  return NextResponse.json({
    domains: normalizeAllowedDomains(bot.allowedDomains),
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

  const domains: string[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.data.domains) {
    if (!raw.trim()) continue;
    const normalized = normalizeDomainEntry(raw);
    if (!normalized) {
      return jsonError(
        `“${raw}” is not a valid domain. Use example.com or *.example.com.`,
        400,
      );
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    domains.push(normalized);
  }
  if (domains.length > MAX_ALLOWED_DOMAINS) {
    return jsonError(
      `You can add up to ${MAX_ALLOWED_DOMAINS} domains.`,
      400,
    );
  }

  await db.bot.update({
    where: { id: botId },
    data: { allowedDomains: domains },
  });

  return NextResponse.json({ domains });
}
