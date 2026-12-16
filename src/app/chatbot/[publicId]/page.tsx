import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatPage } from "@/components/widget/chat-page";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Chat" };

export default async function ChatbotChatPage(
  props: PageProps<"/chatbot/[publicId]">,
) {
  const { publicId } = await props.params;
  const searchParams = await props.searchParams;
  const embedValue = Array.isArray(searchParams.embed)
    ? searchParams.embed[0]
    : searchParams.embed;

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: {
      name: true,
      avatarUrl: true,
      welcomeMessage: true,
      color: true,
      language: true,
      elevenlabsSttEnabled: true,
      elevenlabsApiKey: true,
    },
  });

  if (!bot) notFound();

  const { elevenlabsApiKey, elevenlabsSttEnabled, ...publicBot } = bot;

  const vidValue = Array.isArray(searchParams.vid)
    ? searchParams.vid[0]
    : searchParams.vid;

  return (
    <ChatPage
      publicId={publicId}
      visitorId={vidValue ?? null}
      bot={{
        ...publicBot,
        sttEnabled: Boolean(elevenlabsSttEnabled && elevenlabsApiKey),
        avatarUrl: bot.avatarUrl ? `/api/widget/${publicId}/logo` : null,
      }}
      embed={embedValue === "1"}
    />
  );
}
