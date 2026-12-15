import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { listFlows } from "@/lib/flows/flow-store";

export const metadata: Metadata = { title: "Flows" };

export default async function ChatbotFlowsPage(
  props: PageProps<"/dashboard/chatbots/[id]/flows">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  const flows = await listFlows(bot.id);

  return (
    <ChatbotView
      chatbot={toChatbotRow(bot)}
      initialTab="Flows"
      initialFlows={flows}
    />
  );
}
