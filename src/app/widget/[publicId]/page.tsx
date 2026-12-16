import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { InjectWidget } from "@/components/widget/inject-widget";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chat",
};

/** Public page that only shows the chatbot widget launcher (QR Code target). */
export default async function WidgetLauncherPage(
  props: PageProps<"/widget/[publicId]">,
) {
  const { publicId } = await props.params;

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: { id: true, publicId: true, name: true, active: true },
  });
  if (!bot || !bot.active) notFound();

  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-zinc-50 to-zinc-100 px-6 py-16">
      <div className="max-w-sm text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          {bot.name}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">
          Tap the chat button in the corner to start a conversation.
        </p>
      </div>
      <InjectWidget botId={bot.publicId} />
    </main>
  );
}
