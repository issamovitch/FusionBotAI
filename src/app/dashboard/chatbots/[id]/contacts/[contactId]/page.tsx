import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContactDetail } from "@/components/chatbots/contact-detail";
import { requireRole } from "@/lib/auth-guard";
import { CONTACT_SELECT, toContactRow } from "@/lib/contacts";
import { db } from "@/lib/db";
import { parseMessagePayload } from "@/lib/flows/message-payload";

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
      welcomeMessage: true,
    },
  });
  if (!bot) notFound();

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId: bot.id },
    select: CONTACT_SELECT,
  });
  if (!contact) notFound();

  const messages = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true,
      role: true,
      content: true,
      payload: true,
      createdAt: true,
      tokensIn: true,
      tokensOut: true,
      aiModel: true,
      senderName: true,
    },
  });

  const storedMessages = messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    payload: parseMessagePayload(message.payload),
    senderName: message.senderName,
    createdAt: message.createdAt.toISOString(),
    tokensIn: message.tokensIn,
    tokensOut: message.tokensOut,
    aiModel: message.aiModel,
    live: false,
  }));
  const welcomeMessage = bot.welcomeMessage.trim();
  const thread =
    storedMessages.length > 0
      ? storedMessages
      : welcomeMessage
        ? [
            {
              id: "welcome",
              role: "assistant" as const,
              content: welcomeMessage,
              payload: null,
              senderName: null,
              createdAt: contact.firstSeen.toISOString(),
              tokensIn: 0,
              tokensOut: 0,
              aiModel: null,
              live: false,
            },
          ]
        : [];

  return (
    <ContactDetail
      chatbot={{
        id: bot.id,
        publicId: bot.publicId,
        name: bot.name,
        avatarUrl: bot.avatarUrl ? `/api/widget/${bot.publicId}/logo` : null,
        color: bot.color,
        welcomeMessage,
      }}
      contact={toContactRow(contact)}
      messages={thread}
    />
  );
}
