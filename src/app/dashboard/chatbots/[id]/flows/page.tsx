import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatbotView } from "@/components/chatbots/chatbot-view";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Flows" };

/** Contact-page links open the run logs timeline: ?runs=1&run=<id>. */
function firstParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && raw.trim() ? raw.trim() : null;
}

export default async function ChatbotFlowsPage(
  props: PageProps<"/dashboard/chatbots/[id]/flows">,
) {
  const user = await requireRole("admin", "agency");
  const { id } = await props.params;
  const searchParams = await props.searchParams;

  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: CHATBOT_SELECT,
  });
  if (!bot) notFound();

  const runId = firstParam(searchParams.run);
  const wantRuns = searchParams.runs === "1" || runId !== null;

  return (
    <ChatbotView
      chatbot={toChatbotRow(bot)}
      initialTab="Flows"
      flowsView={wantRuns ? "runs" : "workflows"}
      initialRunId={runId}
    />
  );
}
