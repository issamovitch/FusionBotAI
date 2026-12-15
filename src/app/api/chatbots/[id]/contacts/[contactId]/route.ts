import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { CONTACT_SELECT, toContactRow } from "@/lib/contacts";
import { db } from "@/lib/db";
import { contactSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; contactId: string }> };

async function findContact(botId: string, contactId: string) {
  return db.contact.findFirst({
    where: { id: contactId, botId },
    select: CONTACT_SELECT,
  });
}

/** Used by the contact page to refresh profile data live. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const contact = await findContact(botId, contactId);
  if (!contact) return jsonError("Contact not found", 404);

  return NextResponse.json({ contact: toContactRow(contact) });
}

/** Edits a visitor's name / email. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const existing = await findContact(botId, contactId);
  if (!existing) return jsonError("Contact not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  // Only touch the fields actually present, so a partial update (e.g. just the
  // avatar) never clears profile data.
  const input = (body ?? {}) as Record<string, unknown>;
  const has = (key: string) =>
    Object.prototype.hasOwnProperty.call(input, key);

  const data: Prisma.ContactUpdateInput = {};
  if (has("firstName")) data.firstName = parsed.data.firstName || null;
  if (has("lastName")) data.lastName = parsed.data.lastName || null;
  if (has("email")) {
    data.email = parsed.data.email ? parsed.data.email.toLowerCase() : null;
  }
  if (has("phone")) data.phone = parsed.data.phone || null;
  if (has("gender")) data.gender = parsed.data.gender || null;
  if (has("notes")) data.notes = parsed.data.notes || null;
  if (has("tags") && parsed.data.tags) {
    const seen = new Set<string>();
    data.tags = parsed.data.tags.flatMap((tag) => {
      const value = tag.trim();
      const key = value.toLowerCase();
      if (!value || seen.has(key)) return [];
      seen.add(key);
      return [value];
    });
  }
  if (has("language") && parsed.data.language) {
    data.language = parsed.data.language;
  }
  if (has("avatarUrl") && parsed.data.avatarUrl) {
    data.avatarUrl = parsed.data.avatarUrl;
  }

  const contact = await db.contact.update({
    where: { id: existing.id },
    data,
    select: CONTACT_SELECT,
  });

  return NextResponse.json({ ok: true, contact: toContactRow(contact) });
}

/** Deletes a visitor contact. Conversations stay, unlinked (SetNull). */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const existing = await findContact(botId, contactId);
  if (!existing) return jsonError("Contact not found", 404);

  await db.contact.delete({ where: { id: existing.id } });

  return NextResponse.json({ ok: true, deleted: existing.id });
}
