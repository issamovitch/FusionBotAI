import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { apiUser, jsonError } from "@/lib/auth-guard";
import {
  BUSINESS_DAY_KEYS,
  isValidDateKey,
  isValidTimeZone,
  normalizeBusinessHours,
  parseTimeToMinutes,
} from "@/lib/business-hours";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const timeValue = z
  .string()
  .trim()
  .refine((value) => parseTimeToMinutes(value) !== null, "Use a time like 09:00.");

const rangeSchema = z
  .object({ start: timeValue, end: timeValue })
  .refine((value) => value.start !== value.end, "Start and end times must differ.");

const schema = z.object({
  enabled: z.boolean(),
  timezone: z
    .string()
    .trim()
    .min(1, "Choose a time zone.")
    .max(80)
    .refine(isValidTimeZone, "Choose a valid time zone."),
  hours: z.object(
    Object.fromEntries(
      BUSINESS_DAY_KEYS.map((day) => [
        day,
        z.array(rangeSchema).max(8, "Use up to 8 ranges per day."),
      ]),
    ) as Record<
      (typeof BUSINESS_DAY_KEYS)[number],
      z.ZodArray<typeof rangeSchema>
    >,
  ),
  holidays: z
    .array(
      z
        .string()
        .trim()
        .refine(isValidDateKey, "Holidays must be valid dates."),
    )
    .max(200, "Use up to 200 holidays."),
  offlineMessage: z.string().max(1000, "Keep the offline message under 1000 characters."),
});

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { businessHours: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  return NextResponse.json({
    businessHours: normalizeBusinessHours(bot.businessHours),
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

  const businessHours = normalizeBusinessHours(parsed.data);

  await db.bot.update({
    where: { id: botId },
    data: { businessHours: businessHours as unknown as Prisma.InputJsonValue },
  });

  return NextResponse.json({ businessHours });
}
