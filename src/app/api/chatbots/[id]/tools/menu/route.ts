import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  MAX_MENU_ITEMS,
  normalizeMenuConfig,
} from "@/lib/menu-config";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const menuItemSchema = z.discriminatedUnion("action", [
  z.object({
    id: z.string().trim().max(64).optional(),
    label: z
      .string()
      .trim()
      .min(1, "Enter a label for every custom item.")
      .max(80, "Menu item labels can be at most 80 characters."),
    action: z.literal("url"),
    url: z
      .string()
      .trim()
      .min(1, "Enter a link for every URL menu item.")
      .max(2_000, "That link is too long.")
      .refine(isHttpUrl, "Links must start with http:// or https://."),
  }),
  z.object({
    id: z.string().trim().max(64).optional(),
    label: z
      .string()
      .trim()
      .min(1, "Enter a label for every custom item.")
      .max(80, "Menu item labels can be at most 80 characters."),
    action: z.literal("flow"),
    flowId: z.string().trim().min(1, "Choose a flow for every flow menu item.").max(64),
    flowName: z.string().trim().max(120).optional(),
  }),
]);

const menuSchema = z.object({
  restart: z.boolean(),
  clear: z.boolean(),
  handoff: z.boolean(),
  items: z
    .array(menuItemSchema)
    .max(MAX_MENU_ITEMS, `You can add up to ${MAX_MENU_ITEMS} custom items.`),
});

/** Reads the widget header menu configuration for one chatbot. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { menuConfig: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  return NextResponse.json({ menu: normalizeMenuConfig(bot.menuConfig) });
}

/** Saves the widget header menu configuration. */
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

  const parsed = menuSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const flowIds = Array.from(
    new Set(
      parsed.data.items.flatMap((item) =>
        item.action === "flow" ? [item.flowId] : [],
      ),
    ),
  );
  const flows =
    flowIds.length > 0
      ? await db.flow.findMany({
          where: { botId, id: { in: flowIds } },
          select: { id: true, name: true },
        })
      : [];
  const flowNames = new Map(flows.map((flow) => [flow.id, flow.name]));

  for (const item of parsed.data.items) {
    if (item.action === "flow" && !flowNames.has(item.flowId)) {
      return jsonError(
        `The flow selected for “${item.label}” no longer exists.`,
        400,
      );
    }
  }

  const menu = normalizeMenuConfig({
    restart: parsed.data.restart,
    clear: parsed.data.clear,
    handoff: parsed.data.handoff,
    items: parsed.data.items.map((item) =>
      item.action === "flow"
        ? {
            id: item.id,
            label: item.label,
            action: "flow",
            flowId: item.flowId,
            flowName: flowNames.get(item.flowId) ?? item.flowName,
          }
        : item,
    ),
  });

  await db.bot.update({
    where: { id: botId },
    data: { menuConfig: menu as unknown as Prisma.InputJsonValue },
  });

  return NextResponse.json({ menu });
}
