import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Chatbot" };

export default async function ChatbotPage(
  props: PageProps<"/dashboard/chatbots/[id]">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;

  const bot = await db.bot.findFirst({
    where: agencyScope(user, id),
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  return <ChatbotView chatbot={toChatbotRow(bot)} />;
}

function agencyScope(
  user: { id: string; role: "admin" | "agency" },
  id: string,
) {
  return user.role === "agency" ? { id, agencyId: user.id } : { id };
}
