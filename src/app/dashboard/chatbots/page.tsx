import type { Metadata } from "next";

import { ChatbotTable } from "@/components/chatbots/chatbot-table";
import { requireRole } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Chatbots" };

export default async function ChatbotsPage() {
  const user = await requireRole("admin", "agency");

  const [chatbots, agencies] = await Promise.all([
    db.bot.findMany({
      where: user.role === "agency" ? { agencyId: user.id } : undefined,
      orderBy: { createdAt: "desc" },
      select: CHATBOT_SELECT,
    }),
    user.role === "admin"
      ? db.user.findMany({
          where: { role: "agency" },
          orderBy: { email: "asc" },
          select: { id: true, email: true },
        })
      : Promise.resolve([{ id: user.id, email: user.email }]),
  ]);

  return (
    <div className="fb-fade-up space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
          Chatbots
        </h1>
        <p className="mt-1.5 text-sm text-zinc-600">
          {user.role === "admin"
            ? "Every chatbot on the platform, with its owner."
            : "Create and manage the chatbots on your account."}
        </p>
      </div>

      <ChatbotTable
        initialChatbots={chatbots.map(toChatbotRow)}
        agencies={agencies}
        isAdmin={user.role === "admin"}
      />
    </div>
  );
}
