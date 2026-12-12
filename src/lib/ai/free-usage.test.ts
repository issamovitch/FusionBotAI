import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_FREE_REPLIES_CAP,
  freeRepliesCap,
  freeUsageState,
  freeUsageWarningThreshold,
  freeUsageWindow,
  recordFreeReply,
  type FreeUsageRecord,
  type FreeUsageStore,
} from "@/lib/ai/free-usage";

function memoryStore() {
  const rows = new Map<string, FreeUsageRecord>();

  const store: FreeUsageStore & { rows: typeof rows } = {
    rows,
    async increment({ botId, period }) {
      const key = `${botId}:${period}`;
      const row = rows.get(key) ?? {
        replies: 0,
        alert80At: null,
        alert100At: null,
      };
      row.replies += 1;
      rows.set(key, row);
      return { ...row };
    },
    async claimAlert({ botId, period, level, at }) {
      const key = `${botId}:${period}`;
      const row = rows.get(key);
      if (!row) return false;
      if (level === 80) {
        if (row.alert80At) return false;
        row.alert80At = at;
        return true;
      }
      if (row.alert100At) return false;
      row.alert100At = at;
      return true;
    },
  };

  return store;
}

test("the monthly cap comes from AI_FREE_REPLIES_MONTHLY_CAP", () => {
  assert.equal(freeRepliesCap({}), DEFAULT_FREE_REPLIES_CAP);
  assert.equal(DEFAULT_FREE_REPLIES_CAP, 300);
  assert.equal(freeRepliesCap({ AI_FREE_REPLIES_MONTHLY_CAP: "120" }), 120);
  assert.equal(freeRepliesCap({ AI_FREE_REPLIES_MONTHLY_CAP: "0" }), 300);
  assert.equal(freeRepliesCap({ AI_FREE_REPLIES_MONTHLY_CAP: "nope" }), 300);
});

test("the window resets on the bot's creation day every month", () => {
  const created = new Date("2026-01-14T10:30:00.000Z");

  const midMonth = freeUsageWindow(created, new Date("2026-01-20T00:00:00.000Z"));
  assert.equal(midMonth.period, "2026-01-14");
  assert.equal(midMonth.resetsAt.toISOString(), "2026-02-14T00:00:00.000Z");
  assert.equal(midMonth.resetsLabel, "14 Feb");

  // Before the 14th the previous window is still active.
  const before = freeUsageWindow(created, new Date("2026-01-13T23:59:59.000Z"));
  assert.equal(before.period, "2025-12-14");
  assert.equal(before.resetsAt.toISOString(), "2026-01-14T00:00:00.000Z");
  assert.equal(before.resetsLabel, "14 Jan");

  // Exactly on the reset day starts a new window.
  const resetDay = freeUsageWindow(created, new Date("2026-02-14T00:00:00.000Z"));
  assert.equal(resetDay.period, "2026-02-14");
  assert.equal(resetDay.resetsAt.toISOString(), "2026-03-14T00:00:00.000Z");

  // Month-end dates clamp (31 Jan -> 28 Feb in a non-leap year).
  const endOfMonth = new Date("2026-01-31T08:00:00.000Z");
  assert.equal(
    freeUsageWindow(endOfMonth, new Date("2026-02-01T00:00:00.000Z")).resetsLabel,
    "28 Feb",
  );
  assert.equal(
    freeUsageWindow(endOfMonth, new Date("2026-02-28T00:00:00.000Z")).period,
    "2026-02-28",
  );
});

test("usage state exposes the percentage, cap and 80/100 alert levels", () => {
  const createdAt = new Date("2026-01-14T00:00:00.000Z");
  const now = new Date("2026-01-20T00:00:00.000Z");

  const empty = freeUsageState({ createdAt, replies: 0, cap: 300, now });
  assert.equal(empty.used, 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.alertLevel, 0);
  assert.equal(empty.limitReached, false);
  assert.equal(empty.resetsLabel, "14 Feb");

  const example = freeUsageState({ createdAt, replies: 112, cap: 300, now });
  assert.equal(example.used, 112);
  assert.equal(example.percent, 37);
  assert.equal(example.alertLevel, 0);

  assert.equal(freeUsageWarningThreshold(300), 240);
  assert.equal(
    freeUsageState({ createdAt, replies: 239, cap: 300, now }).alertLevel,
    0,
  );
  assert.equal(
    freeUsageState({ createdAt, replies: 240, cap: 300, now }).alertLevel,
    80,
  );

  const reached = freeUsageState({ createdAt, replies: 300, cap: 300, now });
  assert.equal(reached.alertLevel, 100);
  assert.equal(reached.limitReached, true);
  assert.equal(reached.percent, 100);

  assert.equal(
    freeUsageState({ createdAt, replies: 350, cap: 300, now }).percent,
    100,
  );
});

test("counting only AI replies increments one counter and alerts once per threshold", async () => {
  const store = memoryStore();
  const createdAt = new Date("2026-01-14T00:00:00.000Z");
  const now = new Date("2026-01-20T00:00:00.000Z");
  const { period } = freeUsageWindow(createdAt, now);
  const cap = 300;
  const alerts: number[] = [];

  async function reply() {
    return recordFreeReply({
      store,
      botId: "bot-1",
      period,
      cap,
      now,
      notify: (level) => {
        alerts.push(level);
      },
    });
  }

  // 239 AI replies: still below 80%.
  for (let index = 0; index < 239; index += 1) await reply();
  assert.deepEqual(alerts, []);

  // The 240th reply crosses 80%.
  const warning = await reply();
  assert.equal(warning.record.replies, 240);
  assert.deepEqual(warning.alerts, [80]);
  assert.deepEqual(alerts, [80]);

  // Further replies do not email the same threshold twice.
  await reply();
  assert.deepEqual(alerts, [80]);

  // Replies 242..299 stay below the cap.
  for (let index = 242; index < cap; index += 1) await reply();
  assert.deepEqual(alerts, [80]);

  // The reply that reaches the cap sends the second alert exactly once.
  const reached = await reply();
  assert.equal(reached.record.replies, 300);
  assert.deepEqual(reached.alerts, [100]);
  assert.deepEqual(alerts, [80, 100]);

  const over = await reply();
  assert.deepEqual(over.alerts, []);
  assert.deepEqual(alerts, [80, 100]);
});

test("a new monthly period starts the counter and the alerts again", async () => {
  const store = memoryStore();
  const createdAt = new Date("2026-01-14T00:00:00.000Z");
  const cap = 5;
  const alerts: string[] = [];

  const first = freeUsageWindow(createdAt, new Date("2026-01-20T00:00:00.000Z"));
  for (let index = 0; index < cap; index += 1) {
    await recordFreeReply({
      store,
      botId: "bot-1",
      period: first.period,
      cap,
      now: new Date("2026-01-20T00:00:00.000Z"),
      notify: (level) => {
        alerts.push(`jan-${level}`);
      },
    });
  }
  assert.deepEqual(alerts, ["jan-80", "jan-100"]);

  // The next window is a fresh row, so alerts fire again.
  const second = freeUsageWindow(createdAt, new Date("2026-02-14T00:00:00.000Z"));
  assert.notEqual(second.period, first.period);

  const fresh = await recordFreeReply({
    store,
    botId: "bot-1",
    period: second.period,
    cap,
    now: new Date("2026-02-14T00:00:00.000Z"),
    notify: (level) => {
      alerts.push(`feb-${level}`);
    },
  });

  assert.equal(fresh.record.replies, 1);
  assert.deepEqual(fresh.alerts, []);
  assert.deepEqual(alerts, ["jan-80", "jan-100"]);

  for (let index = 0; index < cap - 1; index += 1) {
    await recordFreeReply({
      store,
      botId: "bot-1",
      period: second.period,
      cap,
      now: new Date("2026-02-15T00:00:00.000Z"),
      notify: (level) => {
        alerts.push(`feb-${level}`);
      },
    });
  }
  assert.deepEqual(alerts, ["jan-80", "jan-100", "feb-80", "feb-100"]);
});
