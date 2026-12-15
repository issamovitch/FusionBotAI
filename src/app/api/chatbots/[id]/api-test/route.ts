import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  ApiRequestError,
  executeApiRequest,
} from "@/lib/flows/api-request";
import { apiRequestNodeConfigSchema } from "@/lib/flows/logic-config";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const VARIABLE_TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

function todayLabel(): string {
  return new Date().toISOString().slice(0, 10);
}

function sampleValue(
  key: string,
  botName: string,
  today: string,
): string {
  switch (key) {
    case "first_name":
      return "Test";
    case "last_name":
      return "Visitor";
    case "name":
      return "Test Visitor";
    case "email":
      return "test@example.com";
    case "phone":
      return "+15550100";
    case "country":
    case "visitor_country":
      return "US";
    case "bot_name":
      return botName;
    case "today":
      return today;
    case "avatar_url":
      return "";
  }

  const lower = key.toLowerCase();
  if (lower.includes("email")) return "test@example.com";
  if (lower.includes("phone")) return "+15550100";
  if (lower === "id" || lower.endsWith("_id")) return "123";
  if (lower.includes("date") || lower.includes("day")) return today;
  if (
    /(?:^|_)(?:number|count|amount|price|total|score|qty|quantity|age)(?:_|$)/.test(
      lower,
    )
  ) {
    return "42";
  }
  if (lower.includes("name")) return "Sample Name";
  if (lower.includes("country")) return "US";
  return "sample";
}

function collectTokens(config: {
  url: string;
  headers: Array<{ key: string; value: string }>;
  body: string;
}): string[] {
  const tokens = new Set<string>();
  const scan = (text: string) => {
    for (const match of text.matchAll(VARIABLE_TOKEN)) {
      tokens.add(match[1]);
    }
  };
  scan(config.url);
  scan(config.body);
  for (const header of config.headers) {
    scan(header.value);
  }
  return [...tokens];
}

/**
 * POST /api/chatbots/:id/api-test
 * Runs one API Request config with sample variable values and returns the
 * response so the builder can build a field tree and map fields.
 */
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

  const parsed = apiRequestNodeConfigSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);
  const config = parsed.data;

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { name: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  const today = todayLabel();
  const sampleValues: Record<string, string> = {};
  for (const key of collectTokens(config)) {
    sampleValues[key] = sampleValue(key, bot.name, today);
  }

  try {
    const result = await executeApiRequest(config, sampleValues);
    return NextResponse.json({
      ok: result.ok,
      status: result.status,
      statusText: result.statusText,
      durationMs: result.durationMs,
      contentType: result.contentType,
      text: result.text.slice(0, 20_000),
      json: result.json,
      sampleValues,
      finalUrl: result.url,
    });
  } catch (error) {
    const message =
      error instanceof ApiRequestError
        ? error.message
        : error instanceof Error
          ? error.message
          : "The request failed.";
    return NextResponse.json(
      { ok: false, error: message, sampleValues },
      { status: 422 },
    );
  }
}
