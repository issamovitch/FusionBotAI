import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "fb_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type SessionRole = "admin" | "agency";
export type SessionPlan = "plan1" | "plan2" | "plan3" | null;

export type SessionClaims = {
  userId: string;
  email: string;
  role: SessionRole;
  plan: SessionPlan;
  ver: number;
};

function signingKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(
  claims: SessionClaims,
): Promise<string> {
  return new SignJWT({
    email: claims.email,
    role: claims.role,
    plan: claims.plan,
    ver: claims.ver,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(signingKey());
}

function isRole(value: unknown): value is SessionRole {
  return value === "admin" || value === "agency";
}

function isPlan(value: unknown): value is SessionPlan {
  return (
    value === null ||
    value === "plan1" ||
    value === "plan2" ||
    value === "plan3"
  );
}

export async function verifySessionToken(
  token: string,
): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      algorithms: ["HS256"],
    });

    if (!payload.sub || !isRole(payload.role) || !isPlan(payload.plan)) {
      return null;
    }

    return {
      userId: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      role: payload.role,
      plan: payload.plan,
      ver: typeof payload.ver === "number" ? payload.ver : 0,
    };
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  // Intentionally no `domain` attribute: the dashboard cookie stays host-only
  // so the separate DEMO_URL origin can never receive or read it.
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
