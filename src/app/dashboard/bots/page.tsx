import type { Metadata } from "next";

import { BotManager } from "@/components/bots/bot-manager";
import { requireRole } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { botLimitForPlan, planLabel } from "@/lib/plans";

export const metadata: Metadata = { title: "Bots" };

export default async function BotsPage() {
  const user = await requireRole("agency");

  const bots = await db.bot.findMany({
    where: { agencyId: user.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      sourceUrl: true,
      status: true,
      lastError: true,
      pagesCrawled: true,
      chunksCount: true,
    },
  });

  return (
    <div className="fb-fade-up space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
          Bots
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-600">
          Create a bot from a website URL, watch it train and retrain it when
          the site changes.
        </p>
      </div>

      <BotManager
        initialBots={bots}
        botLimit={botLimitForPlan(user.plan)}
        planName={planLabel(user.plan)}
      />
    </div>
  );
}
