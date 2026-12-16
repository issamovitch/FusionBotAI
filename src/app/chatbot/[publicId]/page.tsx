import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { ChatPage } from "@/components/widget/chat-page";
import { isEmbedAllowed } from "@/lib/allowed-domains";
import {
  businessHoursStatus,
  normalizeBusinessHours,
} from "@/lib/business-hours";
import { db } from "@/lib/db";
import { normalizeMenuConfig } from "@/lib/menu-config";
import { widgetThemeFromBot } from "@/lib/widget-theme";

export const metadata: Metadata = { title: "Chat" };

function singleParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Parses a valid http(s) origin from the `host` query parameter. */
function parseHostOrigin(value: string | undefined): string | null | "invalid" {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "invalid";
    return url.origin;
  } catch {
    return "invalid";
  }
}

export default async function ChatbotChatPage(
  props: PageProps<"/chatbot/[publicId]">,
) {
  const { publicId } = await props.params;
  const searchParams = await props.searchParams;
  const embedValue = singleParam(searchParams.embed);
  const previewValue = singleParam(searchParams.preview);
  const preview = previewValue === "1";
  const embedOriginValue = parseHostOrigin(singleParam(searchParams.host));
  if (embedOriginValue === "invalid") notFound();

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: {
      active: true,
      allowedDomains: true,
      businessHours: true,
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
  if (!bot.active && !preview) notFound();

  if (embedOriginValue) {
    const headerStore = await headers();
    const request = new Request("http://internal", {
      headers: new Headers(Array.from(headerStore.entries())),
    });
    if (
      !isEmbedAllowed({
        allowedDomains: bot.allowedDomains,
        request,
        embedOrigin: embedOriginValue,
      })
    ) {
      notFound();
    }
  }

  const hours = normalizeBusinessHours(bot.businessHours);
  const openStatus = businessHoursStatus(hours);
  const offlineMessage =
    !preview && openStatus.enabled && !openStatus.isOpen
      ? hours.offlineMessage
      : "";

  const publicBot = {
    name: bot.name,
    avatarUrl: bot.avatarUrl,
    welcomeMessage: bot.welcomeMessage,
    color: bot.color,
    language: bot.language,
  };

  const vidValue = singleParam(searchParams.vid);

  return (
    <ChatPage
      publicId={publicId}
      visitorId={vidValue ?? null}
      embedOrigin={embedOriginValue}
      offlineMessage={offlineMessage}
      bot={{
        ...publicBot,
        sttEnabled: Boolean(bot.elevenlabsSttEnabled && bot.elevenlabsApiKey),
        avatarUrl: bot.avatarUrl ? `/api/widget/${publicId}/logo` : null,
        menu: normalizeMenuConfig(bot.menuConfig),
      }}
      theme={widgetThemeFromBot(bot, publicId)}
      preview={preview}
      embed={embedValue === "1"}
    />
  );
}
