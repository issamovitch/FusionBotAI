import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { listBotUploads } from "@/lib/flows/uploads";

export const metadata: Metadata = { title: "Files" };

export default async function ChatbotFilesPage(
  props: PageProps<"/dashboard/chatbots/[id]/files">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  const files = await listBotUploads(bot.id);

  return (
    <ChatbotView
      chatbot={toChatbotRow(bot)}
      initialTab="Files"
      files={files}
    />
  );
}
