/**
 * Free-access reply quota rules.
 *
 * A free bot gets `AI_FREE_REPLIES_MONTHLY_CAP` AI replies (default 300) per
 * rolling month. The month is anchored to the bot's creation day, so a bot
 * created on the 14th resets on the 14th of every month.
 *
 * Only AI-generated assistant replies count: workflow messages, keyword
 * routes and visitor messages never touch this quota.
 *
 * Keep this file free of Prisma/Next.js so the rules can be unit tested.
 */

export const DEFAULT_FREE_REPLIES_CAP = 300;

/** One reply can never spend more than this, even in free mode. */
export const FREE_REPLY_MAX_OUTPUT_TOKENS = 300;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type FreeUsageAlert = 80 | 100;

export type FreeUsageWindow = {
  /** ISO start date, used as the unique period key ("2026-12-14"). */
  period: string;
  /** Inclusive start of the window. */
  start: Date;
  /** When the counter resets (exclusive end of the window). */
  resetsAt: Date;
  /** Human label for the dashboard ("14 Jan"). */
  resetsLabel: string;
};

function utcAnchor(createdAt: Date, year: number, month: number): Date {
  const day = createdAt.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)));
}

/** The current month window for a bot created on a specific day of month. */
export function freeUsageWindow(
  createdAt: Date,
  now: Date = new Date(),
): FreeUsageWindow {
  const thisMonth = utcAnchor(createdAt, now.getUTCFullYear(), now.getUTCMonth());
  const startedThisMonth = now.getTime() >= thisMonth.getTime();

  const start = startedThisMonth
    ? thisMonth
    : utcAnchor(createdAt, now.getUTCFullYear(), now.getUTCMonth() - 1);
  const resetsAt = startedThisMonth
    ? utcAnchor(createdAt, now.getUTCFullYear(), now.getUTCMonth() + 1)
    : thisMonth;

  return {
    period: start.toISOString().slice(0, 10),
    start,
    resetsAt,
    resetsLabel: `${resetsAt.getUTCDate()} ${MONTHS[resetsAt.getUTCMonth()]}`,
  };
}

/** Monthly cap from the environment, clamped to a usable range. */
export function freeRepliesCap(
  env: Record<string, string | undefined> = process.env,
): number {
  const parsed = Number.parseInt(env.AI_FREE_REPLIES_MONTHLY_CAP ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_FREE_REPLIES_CAP;
  }
  return Math.min(parsed, 100_000);
}

/** First reply at which the owner is warned (80% of the cap). */
export function freeUsageWarningThreshold(cap: number): number {
  return Math.max(1, Math.ceil(cap * 0.8));
}

export type FreeUsageState = {
  used: number;
  cap: number;
  percent: number;
  limitReached: boolean;
  /** Highest threshold reached in this window (0, 80 or 100). */
  alertLevel: 0 | FreeUsageAlert;
  period: string;
  resetsAt: string;
  resetsLabel: string;
};

export function freeUsageState({
  createdAt,
  replies,
  cap,
  now = new Date(),
}: {
  createdAt: Date;
  replies: number;
  cap: number;
  now?: Date;
}): FreeUsageState {
  const window = freeUsageWindow(createdAt, now);
  const used = Math.max(0, Math.trunc(replies));
  const warning = freeUsageWarningThreshold(cap);
  const limitReached = used >= cap;
  const alertLevel: FreeUsageState["alertLevel"] = limitReached
    ? 100
    : used >= warning
      ? 80
      : 0;

  return {
    used,
    cap,
    percent: cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 100,
    limitReached,
    alertLevel,
    period: window.period,
    resetsAt: window.resetsAt.toISOString(),
    resetsLabel: window.resetsLabel,
  };
}

// ---------------------------------------------------------------------------
// Alert accounting (shared by the database store and the unit tests)
// ---------------------------------------------------------------------------

export type FreeUsageRecord = {
  replies: number;
  alert80At: Date | null;
  alert100At: Date | null;
};

export type FreeUsageStore = {
  /** Atomically adds one reply and returns the updated counters. */
  increment(input: { botId: string; period: string }): Promise<FreeUsageRecord>;
  /** Claims a threshold once; false when another reply already claimed it. */
  claimAlert(input: {
    botId: string;
    period: string;
    level: FreeUsageAlert;
    at: Date;
  }): Promise<boolean>;
};

/**
 * Counts one AI reply and returns the thresholds that must notify the owner.
 *
 * The store claims each threshold atomically, so two concurrent replies send
 * at most one email per threshold. A new monthly period is a new row, so the
 * alerts fire again after the reset.
 */
export async function recordFreeReply({
  store,
  botId,
  period,
  cap,
  now = new Date(),
  notify,
}: {
  store: FreeUsageStore;
  botId: string;
  period: string;
  cap: number;
  now?: Date;
  notify: (
    level: FreeUsageAlert,
    record: FreeUsageRecord,
  ) => void | Promise<void>;
}): Promise<{ record: FreeUsageRecord; alerts: FreeUsageAlert[] }> {
  const record = await store.increment({ botId, period });
  const alerts: FreeUsageAlert[] = [];
  const warning = freeUsageWarningThreshold(cap);

  if (record.replies >= warning && !record.alert80At) {
    const claimed = await store.claimAlert({
      botId,
      period,
      level: 80,
      at: now,
    });
    if (claimed) alerts.push(80);
  }

  if (record.replies >= cap && !record.alert100At) {
    const claimed = await store.claimAlert({
      botId,
      period,
      level: 100,
      at: now,
    });
    if (claimed) alerts.push(100);
  }

  for (const level of alerts) {
    try {
      await notify(level, record);
    } catch {
      // An email problem must never break the visitor's reply.
    }
  }

  return { record, alerts };
}
