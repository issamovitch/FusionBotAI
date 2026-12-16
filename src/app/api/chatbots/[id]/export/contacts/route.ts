import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { contactDisplayName } from "@/lib/contacts";
import { safeFilenamePart, toCsv } from "@/lib/csv";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function uniqueColumns(columns: string[]): string[] {
  const counts = new Map<string, number>();
  return columns.map((column) => {
    const base = column.trim() || "Column";
    const count = counts.get(base.toLowerCase()) ?? 0;
    counts.set(base.toLowerCase(), count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

/** GET /api/chatbots/:id/export/contacts — all contacts as CSV. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const [bot, attributes, contacts] = await Promise.all([
    db.bot.findUnique({
      where: { id: botId },
      select: { publicId: true, name: true },
    }),
    db.contactAttribute.findMany({
      where: { botId },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, key: true },
    }),
    db.contact.findMany({
      where: { botId, channel: { not: "test" } },
      orderBy: { firstSeen: "asc" },
      select: {
        id: true,
        channel: true,
        visitorId: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        language: true,
        gender: true,
        notes: true,
        tags: true,
        country: true,
        ip: true,
        userAgent: true,
        browser: true,
        browserVersion: true,
        platform: true,
        platformVersion: true,
        device: true,
        isMobile: true,
        isTablet: true,
        isDesktop: true,
        firstSeen: true,
        lastSeen: true,
        handoffAt: true,
        avatarUrl: true,
        attributeValues: {
          select: { attributeId: true, value: true },
        },
      },
    }),
  ]);

  if (!bot) return jsonError("Chatbot not found", 404);

  const baseColumns = [
    "id",
    "channel",
    "visitor_id",
    "first_name",
    "last_name",
    "full_name",
    "email",
    "phone",
    "language",
    "gender",
    "notes",
    "tags",
    "country",
    "ip",
    "user_agent",
    "browser",
    "browser_version",
    "platform",
    "platform_version",
    "device",
    "is_mobile",
    "is_tablet",
    "is_desktop",
    "created_at",
    "last_seen",
    "handoff_at",
    "avatar_url",
  ];
  const attributeColumns = attributes.map((attribute) => attribute.name);
  const columns = uniqueColumns([...baseColumns, ...attributeColumns]);

  const rows = contacts.map((contact) => {
    const valuesByAttribute = new Map(
      contact.attributeValues.map((entry) => [entry.attributeId, entry.value]),
    );
    return [
      contact.id,
      contact.channel,
      contact.visitorId,
      contact.firstName ?? "",
      contact.lastName ?? "",
      contactDisplayName(contact),
      contact.email ?? "",
      contact.phone ?? "",
      contact.language,
      contact.gender ?? "",
      contact.notes ?? "",
      contact.tags.join("; "),
      contact.country ?? "",
      contact.ip ?? "",
      contact.userAgent ?? "",
      contact.browser ?? "",
      contact.browserVersion ?? "",
      contact.platform ?? "",
      contact.platformVersion ?? "",
      contact.device ?? "",
      contact.isMobile,
      contact.isTablet,
      contact.isDesktop,
      contact.firstSeen.toISOString(),
      contact.lastSeen.toISOString(),
      contact.handoffAt ? contact.handoffAt.toISOString() : "",
      contact.avatarUrl
        ? `/api/chatbots/${botId}/contacts/${contact.id}/avatar`
        : "",
      ...attributes.map((attribute) =>
        valuesByAttribute.get(attribute.id) ?? "",
      ),
    ];
  });

  const csv = toCsv(columns, rows);
  const date = new Date().toISOString().slice(0, 10);
  const filename = `contacts-${safeFilenamePart(bot.publicId)}-${date}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
