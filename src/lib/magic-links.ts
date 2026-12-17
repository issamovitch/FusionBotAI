import "server-only";

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import { demoBaseUrl } from "@/lib/app-url";
import { db } from "@/lib/db";

const TOKEN_VERSION = "v1";

function signingSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is not configured.");
  }
  return secret;
}

function signatureFor({
  id,
  botId,
  targetUrl,
}: {
  id: string;
  botId: string;
  targetUrl: string;
}): string {
  return createHmac("sha256", signingSecret())
    .update(`${TOKEN_VERSION}\n${id}\n${botId}\n${targetUrl}`)
    .digest("base64url");
}

export function signMagicLink({
  id,
  botId,
  targetUrl,
}: {
  id: string;
  botId: string;
  targetUrl: string;
}): string {
  return `${id}.${signatureFor({ id, botId, targetUrl })}`;
}

/** Checks that a stored token still matches this link's bot id and URL. */
export function verifyMagicLinkSignature({
  token,
  id,
  botId,
  targetUrl,
}: {
  token: string;
  id: string;
  botId: string;
  targetUrl: string;
}): boolean {
  try {
    const prefix = `${id}.`;
    if (!token.startsWith(prefix)) return false;
    const provided = token.slice(prefix.length);
    const expected = signatureFor({ id, botId, targetUrl });
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export type MagicLinkRow = {
  id: string;
  targetUrl: string;
  token: string;
  /** Full shareable link on the separate DEMO_URL origin. */
  demoUrl: string;
  createdAt: string;
  lastOpenedAt: string | null;
};

export function demoLinkUrl(token: string): string {
  return `${demoBaseUrl()}/demo/${encodeURIComponent(token)}`;
}

export function toMagicLinkRow(link: {
  id: string;
  targetUrl: string;
  token: string;
  createdAt: Date;
  lastOpenedAt: Date | null;
}): MagicLinkRow {
  return {
    id: link.id,
    targetUrl: link.targetUrl,
    token: link.token,
    demoUrl: demoLinkUrl(link.token),
    createdAt: link.createdAt.toISOString(),
    lastOpenedAt: link.lastOpenedAt?.toISOString() ?? null,
  };
}

export async function createMagicLink(
  botId: string,
  targetUrl: string,
): Promise<MagicLinkRow> {
  const id = randomBytes(12).toString("hex");
  const token = signMagicLink({ id, botId, targetUrl });
  const row = await db.magicLink.create({
    data: { id, botId, targetUrl, token },
    select: {
      id: true,
      targetUrl: true,
      token: true,
      createdAt: true,
      lastOpenedAt: true,
    },
  });
  return toMagicLinkRow(row);
}

/**
 * Finds and verifies a demo link by its token. Returns null when the link was
 * deleted, never existed or its signature no longer matches the stored row.
 */
export async function resolveMagicLink(token: string): Promise<{
  id: string;
  targetUrl: string;
  bot: { id: string; publicId: string; name: string };
} | null> {
  if (!token || token.length > 300) return null;
  const link = await db.magicLink.findUnique({
    where: { token },
    select: {
      id: true,
      botId: true,
      targetUrl: true,
      token: true,
      bot: { select: { id: true, publicId: true, name: true, active: true } },
    },
  });
  if (!link || !link.bot.active) return null;
  if (
    !verifyMagicLinkSignature({
      token: link.token,
      id: link.id,
      botId: link.botId,
      targetUrl: link.targetUrl,
    })
  ) {
    return null;
  }

  await db.magicLink
    .update({
      where: { id: link.id },
      data: { lastOpenedAt: new Date() },
    })
    .catch(() => undefined);

  return {
    id: link.id,
    targetUrl: link.targetUrl,
    bot: link.bot,
  };
}
