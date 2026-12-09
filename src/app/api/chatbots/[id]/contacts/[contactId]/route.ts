import { NextResponse } from "next/server";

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

  const contact = await db.contact.update({
    where: { id: existing.id },
    data: {
      firstName: parsed.data.firstName || null,
      lastName: parsed.data.lastName || null,
      email: parsed.data.email ? parsed.data.email.toLowerCase() : null,
      phone: parsed.data.phone || null,
      gender: parsed.data.gender || null,
      notes: parsed.data.notes || null,
      ...(parsed.data.language ? { language: parsed.data.language } : {}),
      ...(parsed.data.avatarUrl ? { avatarUrl: parsed.data.avatarUrl } : {}),
    },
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
