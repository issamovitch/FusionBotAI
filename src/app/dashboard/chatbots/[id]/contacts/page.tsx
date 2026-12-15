import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { CONTACT_SELECT, toContactRow } from "@/lib/contacts";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Contacts" };

export default async function ChatbotContactsPage(
  props: PageProps<"/dashboard/chatbots/[id]/contacts">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  const contacts = await db.contact.findMany({
    where: { botId: bot.id, channel: { not: "test" } },
    orderBy: { lastSeen: "desc" },
    select: CONTACT_SELECT,
  });

  return (
    <ChatbotView
      chatbot={toChatbotRow(bot)}
      initialTab="Contacts"
      contacts={contacts.map(toContactRow)}
    />
  );
}
