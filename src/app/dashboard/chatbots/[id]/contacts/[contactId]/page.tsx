import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContactDetail } from "@/components/chatbots/contact-detail";
import { requireRole } from "@/lib/auth-guard";
import { parseBlocks } from "@/lib/blocks/schema";
import { CONTACT_SELECT, toContactRow } from "@/lib/contacts";
import { db } from "@/lib/db";
import { listContactRuns } from "@/lib/workflows/runs";

export const metadata: Metadata = { title: "Contact" };

export default async function ContactPage(
  props: PageProps<"/dashboard/chatbots/[id]/contacts/[contactId]">,
) {
  const user = await requireRole("admin", "agency");
  const { id, contactId } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: {
      id: true,
      name: true,
      avatarUrl: true,
      color: true,
      publicId: true,
    },
  });
  if (!bot) notFound();

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId: bot.id },
    select: CONTACT_SELECT,
  });
  if (!contact) notFound();

  const attributes = await db.contactAttribute.findMany({
    where: { botId: bot.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, key: true, type: true },
  });

  const messages = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true,
      role: true,
      content: true,
      parts: true,
      createdAt: true,
      tokensIn: true,
      tokensOut: true,
      aiModel: true,
      senderName: true,
    },
  });

  const runs = await listContactRuns(contact.id);

  return (
    <ContactDetail
      chatbot={{
        id: bot.id,
        publicId: bot.publicId,
        name: bot.name,
        avatarUrl: bot.avatarUrl ? `/api/widget/${bot.publicId}/logo` : null,
        color: bot.color,
      }}
      contact={toContactRow(contact)}
      attributes={attributes}
      messages={messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        blocks: parseBlocks(message.parts),
        senderName: message.senderName,
        createdAt: message.createdAt.toISOString(),
        tokensIn: message.tokensIn,
        tokensOut: message.tokensOut,
        aiModel: message.aiModel,
        live: false,
      }))}
      runs={runs}
    />
  );
}
