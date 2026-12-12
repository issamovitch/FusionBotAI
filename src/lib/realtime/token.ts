import "server-only";

import { SignJWT } from "jose";

import { realtimeSettings } from "@/lib/realtime/config";

export type RealtimeToken = {
  token: string;
  url: string;
};

/**
 * Signs a Centrifugo connection JWT.
 *
 * `channels` is the list of server-side subscriptions the client is allowed to
 * consume — Centrifugo subscribes the connection to them without any client
 * `subscribe` call, so the client can never widen its own access.
 */
export async function createRealtimeToken({
  subject,
  channels,
  ttlSeconds = 60 * 60,
}: {
  subject: string;
  channels: string[];
  ttlSeconds?: number;
}): Promise<RealtimeToken | null> {
  const settings = realtimeSettings();
  if (!settings.enabled) return null;

  const secret = new TextEncoder().encode(settings.tokenSecret);

  const token = await new SignJWT({ channels })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secret);

  return { token, url: settings.publicUrl };
}
