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

function appBaseUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

function dashboardUrl(botId: string) {
  return `${appBaseUrl()}/dashboard/chatbots/${botId}`;
}

function alertHtml({
  title,
  body,
  botName,
  botId,
  action,
}: {
  title: string;
  body: string;
  botName: string;
  botId: string;
  action: string;
}) {
  return `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#111827">
      <h2 style="margin:0 0 16px;font-size:20px">${title}</h2>
      <p style="margin:0 0 8px;color:#4b5563;line-height:1.5">${body}</p>
      <p style="margin:0 0 24px;color:#111827;font-weight:600">${botName}</p>
      <a href="${dashboardUrl(botId)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">
        ${action}
      </a>
      <p style="margin:24px 0 0;color:#6b7280;font-size:13px;line-height:1.5">
        You are receiving this because you own this chatbot on FusionBot AI.
      </p>
    </div>
  `;
}

/** 80% or 100% of the monthly free AI replies for one chatbot. */
export function sendFreeUsageEmail(
  to: string,
  {
    level,
    botName,
    botId,
    used,
    cap,
    resetsLabel,
  }: {
    level: 80 | 100;
    botName: string;
    botId: string;
    used: number;
    cap: number;
    resetsLabel: string;
  },
) {
  const reached = level === 100;
  const title = reached
    ? "Free AI replies used up"
    : "80% of free AI replies used";
  const body = reached
    ? `This chatbot used ${used} of ${cap} free AI replies. AI answers now use the fallback message until the quota resets on ${resetsLabel}, or you add your own API key for unlimited replies.`
    : `This chatbot used ${used} of ${cap} free AI replies. At ${cap} AI answers switch to the fallback message until the quota resets on ${resetsLabel}. Add your own API key any time for unlimited replies.`;
  const text = [
    title,
    "",
    `Chatbot: ${botName}`,
    `Used: ${used} / ${cap} free AI replies`,
    `Resets: ${resetsLabel}`,
    reached
      ? "AI answers now use the fallback message."
      : `At ${cap}, AI answers switch to the fallback message.`,
    "",
    `Open the chatbot: ${dashboardUrl(botId)}`,
  ].join("\n");

  return send(
    to,
    `${title} · ${botName}`,
    text,
    alertHtml({
      title,
      body,
      botName,
      botId,
      action: "Open chatbot settings",
    }),
  );
}

/** An agency-defined email sent by a flow's Send email or Handoff node. */
export function sendFlowEmail({
  to,
  subject,
  text,
}: {
  to: string;
  subject: string;
  text: string;
}) {
  const safe = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827">
      <pre style="margin:0;white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.55">${safe}</pre>
    </div>
  `;
  return send(to, subject, text, html);
}

/** An own-key chatbot whose saved key failed on the last request. */
export function sendAiKeyFailureEmail(
  to: string,
  {
    botName,
    botId,
    message,
  }: {
    botName: string;
    botId: string;
    message: string;
  },
) {
  const title = "Your chatbot's API key failed";
  const body = `The saved API key for this chatbot failed on the last request. Until it works again, visitors receive the fallback message. ${message}`;
  const text = [
    title,
    "",
    `Chatbot: ${botName}`,
    message,
    "",
    `Update the key: ${dashboardUrl(botId)}`,
  ].join("\n");

  return send(
    to,
    `${title} · ${botName}`,
    text,
    alertHtml({
      title,
      body,
      botName,
      botId,
      action: "Update the key",
    }),
  );
}
