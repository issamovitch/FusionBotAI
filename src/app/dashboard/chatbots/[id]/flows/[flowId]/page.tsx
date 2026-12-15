import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { getFlowContext } from "@/lib/flows/flow-store";
import { listVariables } from "@/lib/flows/store";

export const metadata: Metadata = { title: "Flow" };

export default async function ChatbotFlowPage(
  props: PageProps<"/dashboard/chatbots/[id]/flows/[flowId]">,
) {
  const user = await requireRole("admin", "agency");
  const { id, flowId } = await props.params;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  const [context, variables] = await Promise.all([
    getFlowContext(bot.id, flowId),
    listVariables(bot.id),
  ]);
  if (!context) notFound();

  return (
    <ChatbotView
      chatbot={toChatbotRow(bot)}
      initialTab="Flows"
      initialFlow={{
        flowId: context.flow.id,
        context,
        variables,
      }}
    />
  );
}
