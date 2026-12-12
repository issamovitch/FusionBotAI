import { randomBytes } from "node:crypto";

import { after, NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { DEFAULT_AI_ACCESS, defaultAiSelection } from "@/lib/ai/models";
import { crawlBot } from "@/lib/bots/crawl-bot";
import { assertPublicUrl, UnsafeUrlError } from "@/lib/crawl/ssrf";
import { db } from "@/lib/db";
import { botLimitForPlan, planLabel } from "@/lib/plans";
import { createBotSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

const BOT_FIELDS = {
  id: true,
  name: true,
  sourceUrl: true,
  status: true,
  lastError: true,
  pagesCrawled: true,
  chunksCount: true,
  createdAt: true,
} as const;

/** Bots for the signed-in agency. */
export async function GET() {
  const auth = await apiUser("agency");
  if (auth.error) return auth.error;

  const bots = await db.bot.findMany({
    where: { agencyId: auth.user.id },
    orderBy: { createdAt: "asc" },
    select: BOT_FIELDS,
  });

  return NextResponse.json({ bots });
}

/** Creates a bot from a URL and starts the crawl (agency only). */
export async function POST(request: Request) {
  const auth = await apiUser("agency");
  if (auth.error) return auth.error;
  const user = auth.user;

  const limit = botLimitForPlan(user.plan);
  const used = await db.bot.count({ where: { agencyId: user.id } });

  if (limit === 0) {
    return jsonError(
      "No plan is attached to this account, so bots cannot be created.",
      403,
    );
  }
  if (limit !== null && used >= limit) {
    return jsonError(
      `Your plan (${planLabel(user.plan)}) allows ${limit} bot${
        limit === 1 ? "" : "s"
      }. Upgrade to add more.`,
      403,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = createBotSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  let sourceUrl: string;
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(parsed.data.url)
      ? parsed.data.url
      : `https://${parsed.data.url}`;
    const safe = await assertPublicUrl(candidate);
    safe.hash = "";
    sourceUrl = safe.toString();
  } catch (error) {
    if (error instanceof UnsafeUrlError) return jsonError(error.message, 400);
    throw error;
  }

  const publicId = randomBytes(9).toString("base64url");
  const defaultAi = defaultAiSelection();

  const bot = await db.bot.create({
    data: {
      agencyId: user.id,
      name: parsed.data.name,
      sourceUrl,
      publicId,
      status: "crawling",
      crawlStartedAt: new Date(),
      aiAccess: DEFAULT_AI_ACCESS,
      aiProvider: defaultAi.provider,
      model: defaultAi.model,
    },
    select: BOT_FIELDS,
  });

  // Send the response now; crawl after it is finished.
  after(() => crawlBot(bot.id));

  return NextResponse.json({ ok: true, bot }, { status: 201 });
}
