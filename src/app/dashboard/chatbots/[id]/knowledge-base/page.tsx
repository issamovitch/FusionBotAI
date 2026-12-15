import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Knowledge Base" };

export default async function ChatbotKnowledgeBasePage(
  props: PageProps<"/dashboard/chatbots/[id]/knowledge-base">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  return (
    <ChatbotView chatbot={toChatbotRow(bot)} initialTab="Knowledge Base" />
  );
}
