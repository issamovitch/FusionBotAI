export const PLAN_LIMITS = {
  plan1: { bots: 3, replies: 500 },
  plan2: { bots: 10, replies: 2000 },
  plan3: { bots: null, replies: 5000 }, // null = unlimited bots
} as const;

export type PlanId = keyof typeof PLAN_LIMITS;

export const PLAN_IDS = ["plan1", "plan2", "plan3"] as const;

/** Plan names are the public names: plan1, plan2, plan3. */
export function planLabel(plan: string | null | undefined): string {
  return plan ?? "No plan";
}

export function isPlanId(value: string): value is PlanId {
  return value === "plan1" || value === "plan2" || value === "plan3";
}

/**
 * A later purchase should never lower an account's plan (e.g. plan1 then
 * plan3), so callers compare with this when applying a JVZoo product.
 */
export function planRank(plan: PlanId | null): number {
  if (!plan) return 0;
  return PLAN_IDS.indexOf(plan) + 1;
}

export function higherPlan(a: PlanId | null, b: PlanId | null): PlanId | null {
  return planRank(a) >= planRank(b) ? a : b;
}

export function botLimitForPlan(plan: PlanId | null): number | null {
  return plan ? PLAN_LIMITS[plan].bots : 0;
}

export function replyLimitForPlan(plan: PlanId | null): number {
  return plan ? PLAN_LIMITS[plan].replies : 0;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hosted AI window for a JVZoo purchase: plan1/plan2 include 12 months, plan3
 * is monthly and is renewed by each BILL. Never shorten a window that is
 * already further out.
 */
export function hostedAiUntilFor(plan: PlanId, current: Date | null): Date {
  const target = new Date(
    Date.now() + (plan === "plan3" ? 35 : 365) * DAY_MS,
  );
  return current && current.getTime() > target.getTime() ? current : target;
}
