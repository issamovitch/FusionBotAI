import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { sendPasswordResetEmail } from "@/lib/email";
import { issueResetToken, resetPasswordUrl } from "@/lib/password-reset";
import { clientIp, rateLimit } from "@/lib/request";
import { firstIssue, forgotPasswordSchema } from "@/lib/validation";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstIssue(parsed.error) },
      { status: 400 },
    );
  }

  const ipLimit = rateLimit(`forgot:ip:${clientIp(request)}`, 5, 15 * 60_000);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429 },
    );
  }

  const { email } = parsed.data;
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, email: true },
  });

  // Always return the same response, whether or not the account exists.
  const generic = {
    ok: true,
    message: "If an account exists for that email, a reset link is on its way.",
  };

  if (!user) {
    return NextResponse.json(generic);
  }

  const token = await issueResetToken(user.id);
  const resetUrl = resetPasswordUrl(token);

  let delivered = false;
  try {
    const result = await sendPasswordResetEmail(user.email, resetUrl);
    delivered = result.delivered;
  } catch (error) {
    console.error("[auth] Failed to send password reset email:", error);
  }

  // In development, surface the link so auth can be tested without SMTP.
  if (!delivered && process.env.NODE_ENV !== "production") {
    return NextResponse.json({ ...generic, devResetUrl: resetUrl });
  }

  return NextResponse.json(generic);
}
