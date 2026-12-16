import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatPage } from "@/components/widget/chat-page";
import { db } from "@/lib/db";
import { normalizeMenuConfig } from "@/lib/menu-config";
import { widgetThemeFromBot } from "@/lib/widget-theme";

export const metadata: Metadata = { title: "Chat" };

export default async function ChatbotChatPage(
  props: PageProps<"/chatbot/[publicId]">,
) {
  const { publicId } = await props.params;
  const searchParams = await props.searchParams;
  const embedValue = Array.isArray(searchParams.embed)
    ? searchParams.embed[0]
    : searchParams.embed;
  const previewValue = Array.isArray(searchParams.preview)
    ? searchParams.preview[0]
    : searchParams.preview;

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: {
      name: true,
      avatarUrl: true,
      welcomeMessage: true,
      color: true,
      language: true,
      themeMode: true,
      themeFont: true,
      themeSubtitle: true,
      launcherIconUrl: true,
      launcherPosition: true,
      themeCorners: true,
      themeSize: true,
      customCss: true,
      menuConfig: true,
      elevenlabsSttEnabled: true,
      elevenlabsApiKey: true,
    },
  });

  if (!bot) notFound();

  const { elevenlabsApiKey, elevenlabsSttEnabled, menuConfig, ...publicBot } =
    bot;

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
        menu: normalizeMenuConfig(menuConfig),
      }}
      theme={widgetThemeFromBot(bot, publicId)}
      preview={previewValue === "1"}
      embed={embedValue === "1"}
    />
  );
}
