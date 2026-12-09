import "server-only";

import nodemailer from "nodemailer";

const from = () =>
  process.env.EMAIL_FROM || "FusionBot AI <no-reply@fusionbotai.com>";

function getTransport() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;

  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS ?? "";

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: user ? { user, pass } : undefined,
  });
}

async function send(to: string, subject: string, text: string, html: string) {
  const transport = getTransport();

  if (!transport) {
    // Dev fallback so auth can be tested without SMTP credentials.
    console.log(
      `\n[email] SMTP not configured. Would send to ${to}:\n${subject}\n${text}\n`,
    );
    return { delivered: false as const };
  }

  await transport.sendMail({ from: from(), to, subject, text, html });
  return { delivered: true as const };
}

export function sendPasswordResetEmail(to: string, resetUrl: string) {
  const text = [
    "Someone requested a password reset for your FusionBot AI account.",
    "",
    `Set a new password: ${resetUrl}`,
    "",
    "This link expires in 1 hour. If you did not request it, ignore this email.",
  ].join("\n");

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#111827">
      <h2 style="margin:0 0 16px;font-size:20px">Reset your FusionBot AI password</h2>
      <p style="margin:0 0 24px;color:#4b5563;line-height:1.5">
        Click the button below to choose a new password. This link expires in 1 hour.
      </p>
      <a href="${resetUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">
        Set new password
      </a>
      <p style="margin:24px 0 0;color:#6b7280;font-size:13px;line-height:1.5">
        If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  return send(to, "Reset your FusionBot AI password", text, html);
}
