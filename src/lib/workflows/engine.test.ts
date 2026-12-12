import assert from "node:assert/strict";
import test from "node:test";

import {
  handleWorkflowTurn,
  routeWorkflowTurn,
  startWorkflow,
  type WorkflowTurnInput,
} from "@/lib/workflows/engine";
import {
  firstMatchingRule,
  interpolate,
  interpolateBlocks,
  validateAnswer,
} from "@/lib/workflows/logic";
import type { RequiredField } from "@/lib/workflows/required-fields";
import {
  explicitCancelReason,
  extractFieldFromMessage,
  keywordMatches,
} from "@/lib/workflows/routing";
import type {
  ContactSaveTarget,
  CreateRunInput,
  IntentRouteDecision,
  RunLogInput,
  RunPatch,
  RunSnapshot,
  WorkflowSnapshot,
  WorkflowStepSnapshot,
  WorkflowStore,
  WorkflowTrigger,
  WorkflowTurnDeps,
} from "@/lib/workflows/types";

// ---------------------------------------------------------------------------
// In-memory store: mirrors what the Prisma store persists between turns.
// ---------------------------------------------------------------------------

type StoredRun = RunSnapshot & {
  endReason: string | null;
  completedAt: Date | null;
  lastActivityAt: Date;
};

type MemoryState = {
  workflows: Map<string, WorkflowSnapshot>;
  steps: Map<string, WorkflowStepSnapshot[]>;
  runs: Map<string, StoredRun>;
  logs: RunLogInput[];
  contactSaves: {
    contactId: string;
    target: ContactSaveTarget;
    value: string;
  }[];
  nextRunId: number;
};

function newState(): MemoryState {
  return {
    workflows: new Map(),
    steps: new Map(),
    runs: new Map(),
    logs: [],
    contactSaves: [],
    nextRunId: 1,
  };
}

class MemoryStore implements WorkflowStore {
  readonly state: MemoryState;

  constructor(state: MemoryState = newState()) {
    this.state = state;
  }

  /** Simulates a server restart: new engine, same persisted data. */
  clone(): MemoryStore {
    return new MemoryStore(this.state);
  }

  addWorkflow(workflow: WorkflowSnapshot, steps: WorkflowStepSnapshot[]) {
    this.state.workflows.set(workflow.id, workflow);
    this.state.steps.set(
      `${workflow.id}:${workflow.publishedVersion ?? 1}`,
      [...steps].sort((a, b) => a.position - b.position),
    );
  }

  runsFor(contactId: string): StoredRun[] {
    return [...this.state.runs.values()].filter(
      (run) => run.contactId === contactId,
    );
  }

  async findActiveRun(contactId: string): Promise<RunSnapshot | null> {
    const runs = this.runsFor(contactId)
      .filter((run) => run.status === "running" || run.status === "waiting")
      .sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime());
    return runs[0]
      ? {
          ...runs[0],
          variables: { ...runs[0].variables },
          pendingFields: [...runs[0].pendingFields],
        }
      : null;
  }

  async findWorkflow(workflowId: string): Promise<WorkflowSnapshot | null> {
    return this.state.workflows.get(workflowId) ?? null;
  }

  async findTriggerWorkflow(
    botId: string,
    trigger: WorkflowTrigger,
  ): Promise<WorkflowSnapshot | null> {
    for (const workflow of this.state.workflows.values()) {
      if (
        workflow.botId === botId &&
        workflow.triggerType === trigger &&
        workflow.active &&
        workflow.publishedVersion !== null
      ) {
        return workflow;
      }
    }
    return null;
  }

  async listRoutableWorkflows(botId: string): Promise<WorkflowSnapshot[]> {
    return [...this.state.workflows.values()].filter(
      (workflow) =>
        workflow.botId === botId &&
        workflow.active &&
        workflow.publishedVersion !== null &&
        (workflow.triggerType === "keyword" ||
          workflow.triggerType === "intent"),
    );
  }

  async getSteps(
    workflowId: string,
    version: number,
  ): Promise<WorkflowStepSnapshot[]> {
    return this.state.steps.get(`${workflowId}:${version}`) ?? [];
  }

  async createRun(input: CreateRunInput): Promise<RunSnapshot> {
    const run: StoredRun = {
      id: `run_${this.state.nextRunId++}`,
      workflowId: input.workflow.id,
      workflowVersion: input.workflow.publishedVersion ?? 1,
      botId: input.botId,
      contactId: input.contactId,
      channel: input.channel,
      status: "running",
      currentStepKey: null,
      variables: { ...(input.variables ?? {}) },
      pendingFields: input.pendingFields ? [...input.pendingFields] : [],
      endReason: null,
      completedAt: null,
      lastActivityAt: new Date(),
    };
    this.state.runs.set(run.id, run);
    return {
      ...run,
      variables: { ...run.variables },
      pendingFields: [...run.pendingFields],
    };
  }

  async updateRun(runId: string, patch: RunPatch): Promise<void> {
    const run = this.state.runs.get(runId);
    if (!run) throw new Error(`Unknown run ${runId}`);
    if (patch.status !== undefined) run.status = patch.status;
    if (patch.currentStepKey !== undefined) {
      run.currentStepKey = patch.currentStepKey;
    }
    if (patch.variables !== undefined) {
      run.variables = { ...patch.variables };
    }
    if (patch.pendingFields !== undefined) {
      run.pendingFields = [...patch.pendingFields];
    }
    if (patch.endReason !== undefined) run.endReason = patch.endReason;
    if (patch.completedAt !== undefined) run.completedAt = patch.completedAt;
    run.lastActivityAt = patch.lastActivityAt ?? new Date();
  }

  async log(entry: RunLogInput): Promise<void> {
    this.state.logs.push(entry);
  }

  async saveContactAnswer(
    contactId: string,
    target: ContactSaveTarget,
    value: string,
  ): Promise<boolean> {
    this.state.contactSaves.push({ contactId, target, value });
    return true;
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BOT = "bot_1";
const CONTACT = "contact_1";

type StepInput = Partial<WorkflowStepSnapshot> &
  Pick<WorkflowStepSnapshot, "key" | "type" | "position" | "config">;

function workflow(
  overrides: Partial<WorkflowSnapshot> = {},
): WorkflowSnapshot {
  return {
    id: "wf_getting_started",
    botId: BOT,
    name: "Getting started",
    triggerType: "conversation_start",
    triggerDescription: "Collects the visitor's name, email and phone.",
    keywords: [],
    keywordMode: "contains",
    requiredFields: [],
    active: true,
    publishedVersion: 1,
    ...overrides,
  };
}

function steps(...input: StepInput[]): WorkflowStepSnapshot[] {
  return input.map((step) => ({
    nextKey: null,
    branches: null,
    ...step,
  }));
}

function turn(
  store: MemoryStore,
  message: string,
  isFirstMessage = false,
  contactId = CONTACT,
) {
  return handleWorkflowTurn(store, {
    botId: BOT,
    contactId,
    channel: "web",
    message,
    isFirstMessage,
  });
}

function gettingStarted(): {
  workflow: WorkflowSnapshot;
  steps: WorkflowStepSnapshot[];
} {
  return {
    workflow: workflow(),
    steps: steps(
      {
        key: "welcome",
        type: "message",
        position: 0,
        config: { text: "Hi there!" },
        nextKey: "ask_name",
      },
      {
        key: "ask_name",
        type: "ask",
        position: 1,
        config: {
          field: "name",
          type: "name",
          prompt: "What's your name?",
          retryPrompt: "Please type your name.",
          saveTo: { type: "contact_field", field: "firstName" },
        },
        nextKey: "ask_email",
      },
      {
        key: "ask_email",
        type: "ask",
        position: 2,
        config: {
          field: "email",
          type: "email",
          prompt: "Thanks {name}! What's your email?",
          saveTo: { type: "contact_field", field: "email" },
        },
        nextKey: "ask_phone",
      },
      {
        key: "ask_phone",
        type: "ask",
        position: 3,
        config: {
          field: "phone",
          type: "phone",
          prompt: "Your phone?",
          saveTo: { type: "contact_field", field: "phone" },
        },
        nextKey: "thanks",
      },
      {
        key: "thanks",
        type: "end",
        position: 4,
        config: { text: "Thanks {name}! 🎉", reason: "details_collected" },
      },
    ),
  };
}

function seedGettingStarted(store: MemoryStore) {
  const fixture = gettingStarted();
  store.addWorkflow(fixture.workflow, fixture.steps);
  return fixture;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test("starts a conversation-start workflow and asks for the name", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  const result = await turn(store, "hello", true);

  assert.ok(result);
  assert.equal(result.status, "waiting");
  assert.equal(result.workflowName, "Getting started");
  assert.deepEqual(
    result.messages.map((message) => message.kind),
    ["message", "ask"],
  );
  assert.equal(result.messages[0].text, "Hi there!");
  assert.equal(result.messages[1].text, "What's your name?");

  const runs = store.runsFor(CONTACT);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "waiting");
  assert.equal(runs[0].currentStepKey, "ask_name");
  assert.equal(runs[0].workflowVersion, 1);
});

test("returns null when the first message has no workflow to start", async () => {
  const store = new MemoryStore();

  assert.equal(await turn(store, "hello", true), null);
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("returns null on later messages when no run is active", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  assert.equal(await turn(store, "hello again", false), null);
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("does not start an unpublished or inactive workflow", async () => {
  const store = new MemoryStore();

  const unpublished = gettingStarted();
  unpublished.workflow = workflow({ publishedVersion: null });
  store.addWorkflow(unpublished.workflow, unpublished.steps);

  assert.equal(await turn(store, "hello", true), null);

  const inactive = gettingStarted();
  inactive.workflow = workflow({ id: "wf_inactive", active: false });
  store.addWorkflow(inactive.workflow, inactive.steps);

  assert.equal(await turn(store, "hello", true), null);
});

test("retries an invalid name with the short retry prompt only", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  await turn(store, "hello", true);
  const result = await turn(store, "12345");

  assert.ok(result);
  assert.equal(result.status, "waiting");
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].kind, "error");
  assert.match(result.messages[0].text, /valid name/i);
  assert.match(result.messages[0].text, /Please type your name\./);
  assert.doesNotMatch(result.messages[0].text, /What's your name\?/);

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.currentStepKey, "ask_name");
  assert.equal(run.variables.name, undefined);
  assert.equal(store.state.contactSaves.length, 0);
});

test("collects name, email and phone, then ends with an interpolated message", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  await turn(store, "hello", true);

  const nameTurn = await turn(store, "Ada Lovelace");
  assert.ok(nameTurn);
  assert.equal(nameTurn.status, "waiting");
  assert.equal(nameTurn.contactUpdated, true);
  assert.equal(nameTurn.messages.at(-1)?.text, "Thanks Ada Lovelace! What's your email?");

  const emailTurn = await turn(store, "ada@example.com");
  assert.ok(emailTurn);
  assert.equal(emailTurn.status, "waiting");
  assert.equal(emailTurn.contactUpdated, true);
  assert.equal(emailTurn.messages.at(-1)?.text, "Your phone?");

  const phoneTurn = await turn(store, "+1 (555) 123-4567");
  assert.ok(phoneTurn);
  assert.equal(phoneTurn.status, "completed");
  assert.equal(phoneTurn.contactUpdated, true);
  assert.equal(phoneTurn.messages.length, 1);
  assert.equal(phoneTurn.messages[0].kind, "end");
  assert.equal(phoneTurn.messages[0].text, "Thanks Ada Lovelace! 🎉");

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.status, "completed");
  assert.equal(run.currentStepKey, null);
  assert.equal(run.endReason, "details_collected");
  assert.deepEqual(run.variables, {
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+1 (555) 123-4567",
  });

  // Every answered ask is logged with its input and stored value.
  const askLogs = store.state.logs.filter(
    (entry) =>
      entry.stepType === "ask" &&
      entry.output !== null &&
      typeof entry.output === "object" &&
      "value" in entry.output,
  );
  assert.equal(askLogs.length, 3);
  assert.deepEqual(askLogs[0].output, {
    field: "name",
    value: "Ada Lovelace",
    saveTo: { type: "contact_field", field: "firstName" },
  });

  assert.deepEqual(
    store.state.contactSaves.map((entry) => entry.target),
    [
      { type: "contact_field", field: "firstName" },
      { type: "contact_field", field: "email" },
      { type: "contact_field", field: "phone" },
    ],
  );
  assert.ok(store.state.contactSaves.every((entry) => entry.contactId === CONTACT));
});

test("ask can save an answer to a custom contact attribute", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_company", name: "Company details" }),
    steps(
      {
        key: "ask_company",
        type: "ask",
        position: 0,
        config: {
          field: "company",
          type: "text",
          prompt: "Which company do you work for?",
          saveTo: { type: "attribute", attributeId: "attr_company" },
        },
        nextKey: "done",
      },
      {
        key: "done",
        type: "end",
        position: 1,
        config: { text: "Nice, {company}!" },
      },
    ),
  );

  await turn(store, "hi", true);
  const result = await turn(store, "Acme Ltd");

  assert.ok(result);
  assert.equal(result.status, "completed");
  assert.equal(result.contactUpdated, true);
  assert.deepEqual(store.state.contactSaves, [
    {
      contactId: CONTACT,
      target: { type: "attribute", attributeId: "attr_company" },
      value: "Acme Ltd",
    },
  ]);
  assert.equal(result.messages.at(-1)?.text, "Nice, Acme Ltd!");
});

test("ask with a variable-only save target never touches the contact", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_variable", name: "Variable only" }),
    steps(
      {
        key: "ask_choice",
        type: "ask",
        position: 0,
        config: {
          field: "choice",
          type: "text",
          prompt: "Pick one",
          saveTo: { type: "variable" },
        },
        nextKey: "done",
      },
      {
        key: "done",
        type: "end",
        position: 1,
        config: { text: "You picked {choice}." },
      },
    ),
  );

  await turn(store, "hi", true);
  const result = await turn(store, "the blue one");

  assert.ok(result);
  assert.equal(result.contactUpdated, undefined);
  assert.equal(store.state.contactSaves.length, 0);
  assert.equal(result.messages.at(-1)?.text, "You picked the blue one.");
});

test("a run survives an engine restart between messages", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  await turn(store, "hello", true);
  await turn(store, "Grace Hopper");

  // New engine instance, same persisted state (like a redeploy mid-run).
  const restarted = store.clone();
  const result = await turn(restarted, "grace@example.com");

  assert.ok(result);
  assert.equal(result.status, "waiting");
  assert.equal(result.messages.at(-1)?.text, "Your phone?");

  const run = restarted.runsFor(CONTACT)[0];
  assert.equal(run.variables.name, "Grace Hopper");
  assert.equal(run.variables.email, "grace@example.com");
});

test("condition steps route on stored variables", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_condition", name: "VIP check", publishedVersion: 3 }),
    steps(
      {
        key: "ask_name",
        type: "ask",
        position: 0,
        config: { field: "name", type: "name", prompt: "Name?" },
        nextKey: "check",
      },
      {
        key: "check",
        type: "condition",
        position: 1,
        config: {},
        branches: {
          rules: [
            { variable: "name", operator: "equals", value: "Ada", next: "vip" },
          ],
          else: "regular",
        },
      },
      {
        key: "vip",
        type: "message",
        position: 2,
        config: { text: "Welcome back, {name}." },
        nextKey: "done",
      },
      {
        key: "regular",
        type: "message",
        position: 3,
        config: { text: "Nice to meet you, {name}." },
        nextKey: "done",
      },
      {
        key: "done",
        type: "end",
        position: 4,
        config: {},
      },
    ),
  );

  await turn(store, "hi", true);
  const result = await turn(store, "Ada");

  assert.ok(result);
  assert.equal(result.status, "completed");
  assert.deepEqual(
    result.messages.map((message) => message.text),
    ["Welcome back, Ada."],
  );

  // The run used its own published snapshot (3), not the draft.
  assert.equal(store.runsFor(CONTACT)[0].workflowVersion, 3);
});

test("condition falls back to the else branch", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_else", name: "Else check" }),
    steps(
      {
        key: "ask_name",
        type: "ask",
        position: 0,
        config: { field: "name", type: "name", prompt: "Name?" },
        nextKey: "check",
      },
      {
        key: "check",
        type: "condition",
        position: 1,
        config: {},
        branches: {
          rules: [
            { variable: "name", operator: "equals", value: "Ada", next: "vip" },
          ],
          else: "regular",
        },
      },
      {
        key: "vip",
        type: "message",
        position: 2,
        config: { text: "VIP" },
      },
      {
        key: "regular",
        type: "message",
        position: 3,
        config: { text: "Regular" },
      },
    ),
  );

  await turn(store, "hi", true);
  const result = await turn(store, "Linus");

  assert.ok(result);
  assert.equal(result.messages.at(-1)?.text, "Regular");
  assert.equal(result.status, "completed");
});

test("startWorkflow runs a specific published workflow for this bot", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_manual", name: "Manual flow", triggerType: "intent" }),
    steps(
      {
        key: "hello",
        type: "message",
        position: 0,
        config: { text: "Started manually" },
        nextKey: "done",
      },
      {
        key: "done",
        type: "end",
        position: 1,
        config: {},
      },
    ),
  );

  const result = await startWorkflow(store, {
    botId: BOT,
    contactId: CONTACT,
    channel: "web",
    workflowId: "wf_manual",
  });

  assert.ok(result);
  assert.equal(result.status, "completed");
  assert.equal(result.messages[0].text, "Started manually");

  const rejected = await startWorkflow(store, {
    botId: "another_bot",
    contactId: CONTACT,
    channel: "web",
    workflowId: "wf_manual",
  });
  assert.equal(rejected, null);
});

test("go-to starts the target workflow and chains its messages", async () => {  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_a", name: "Workflow A" }),
    steps(
      {
        key: "intro",
        type: "message",
        position: 0,
        config: { text: "A: hello" },
        nextKey: "jump",
      },
      {
        key: "jump",
        type: "goto",
        position: 1,
        config: { workflowId: "wf_b" },
      },
    ),
  );

  store.addWorkflow(
    workflow({ id: "wf_b", name: "Workflow B", triggerType: "intent" }),
    steps(
      {
        key: "b_intro",
        type: "message",
        position: 0,
        config: { text: "B: hi" },
        nextKey: "b_end",
      },
      {
        key: "b_end",
        type: "end",
        position: 1,
        config: { text: "B: bye" },
      },
    ),
  );

  const result = await turn(store, "hello", true);

  assert.ok(result);
  assert.equal(result.status, "completed");
  assert.deepEqual(
    result.messages.map((message) => message.text),
    ["A: hello", "B: hi", "B: bye"],
  );

  const runs = store.runsFor(CONTACT);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].status, "completed");
  assert.equal(runs[0].endReason, "goto");
  assert.equal(runs[1].workflowId, "wf_b");
  assert.equal(runs[1].endReason, "end");
});

test("custom ask validation uses the configured pattern and message", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({
      id: "wf_order",
      name: "Order status",
      triggerType: "intent",
    }),
    steps(
      {
        key: "ask_order",
        type: "ask",
        position: 0,
        config: {
          field: "order_id",
          type: "custom",
          pattern: "^ORD-\\d{4}$",
          prompt: "What's your order ID?",
          errorMessage: "Order IDs look like ORD-1234.",
        },
        nextKey: "done",
      },
      {
        key: "done",
        type: "end",
        position: 1,
        config: { text: "Looking up {order_id}…" },
      },
    ),
  );

  // Not a conversation-start workflow, so start the run manually.
  const run = await store.createRun({
    workflow: (await store.findWorkflow("wf_order"))!,
    botId: BOT,
    contactId: CONTACT,
    channel: "web",
  });
  assert.equal(run.workflowVersion, 1);

  const invalid = await turn(store, "1234");
  assert.ok(invalid);
  assert.equal(invalid.messages[0].kind, "error");
  assert.match(invalid.messages[0].text, /ORD-1234/);

  const valid = await turn(store, "ORD-1234");
  assert.ok(valid);
  assert.equal(valid.status, "completed");
  assert.deepEqual(valid.messages.at(-1)?.text, "Looking up ORD-1234…");
});

test("missing steps fail the run instead of looping", async () => {
  const store = new MemoryStore();

  store.addWorkflow(
    workflow({ id: "wf_broken" }),
    steps(
      {
        key: "start",
        type: "message",
        position: 0,
        config: { text: "hi" },
        nextKey: "does_not_exist",
      },
    ),
  );

  const result = await turn(store, "hello", true);

  assert.ok(result);
  assert.equal(result.status, "failed");
  assert.equal(store.runsFor(CONTACT)[0].endReason, "missing_step");
  assert.ok(
    store.state.logs.some((entry) => entry.error?.includes("does_not_exist")),
  );
});

test("blank message is treated as a validation error for an ask", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);

  await turn(store, "hello", true);
  const result = await turn(store, "   ");

  assert.ok(result);
  assert.equal(result.status, "waiting");
  assert.match(result.messages[0].text, /type an answer/i);
});

// ---------------------------------------------------------------------------
// Logic helpers
// ---------------------------------------------------------------------------

test("interpolate replaces single- and double-brace variables", () => {
  assert.equal(
    interpolate("Hi {name}, order {{order_id}}!", {
      name: "Ada",
      order_id: "ORD-1",
    }),
    "Hi Ada, order ORD-1!",
  );
  assert.equal(interpolate("Hi {missing}!", {}), "Hi !");
  assert.equal(interpolate("No placeholders", { name: "Ada" }), "No placeholders");
});

test("block interpolation reaches cards and buttons but not URLs", () => {
  const blocks = interpolateBlocks(
    [
      { type: "text", text: "Hi {name}" },
      {
        type: "card",
        card: {
          title: "Hello {name}",
          text: "Email: {email}",
          imageUrl: "https://example.com/{name}.png",
          buttons: [{ label: "Book {name}", action: "reply", value: "Book" }],
        },
      },
    ],
    { name: "Ada", email: "ada@example.com" },
  );

  assert.equal(blocks[0].type === "text" ? blocks[0].text : "", "Hi Ada");
  const card = blocks[1].type === "card" ? blocks[1].card : null;
  assert.ok(card);
  assert.equal(card.title, "Hello Ada");
  assert.equal(card.text, "Email: ada@example.com");
  assert.equal(card.imageUrl, "https://example.com/{name}.png");
  assert.equal(card.buttons?.[0].label, "Book Ada");
});

test("validateAnswer accepts names, emails and phone numbers", () => {
  assert.deepEqual(validateAnswer("Ada Lovelace", { field: "n", type: "name", prompt: "?" }), {
    ok: true,
    value: "Ada Lovelace",
  });
  assert.equal(
    validateAnswer("not-an-email", { field: "e", type: "email", prompt: "?" }).ok,
    false,
  );
  assert.equal(
    validateAnswer("ada@example.com", { field: "e", type: "email", prompt: "?" }).ok,
    true,
  );
  assert.equal(
    validateAnswer("abc", { field: "p", type: "phone", prompt: "?" }).ok,
    false,
  );
  assert.equal(
    validateAnswer("+1 (555) 123-4567", { field: "p", type: "phone", prompt: "?" }).ok,
    true,
  );
});

test("firstMatchingRule handles all supported operators", () => {
  const vars = { city: "Paris", count: "3", empty: "" };

  const rules = [
    { variable: "city", operator: "starts_with" as const, value: "Par", next: "a" },
    { variable: "city", operator: "contains" as const, value: "ari", next: "b" },
    { variable: "count", operator: "greater_than" as const, value: "2", next: "c" },
    { variable: "empty", operator: "not_exists" as const, value: "", next: "d" },
    { variable: "city", operator: "equals" as const, value: "paris", next: "e" },
  ];

  assert.equal(firstMatchingRule(rules, vars)?.next, "a");
  assert.equal(
    firstMatchingRule(
      [{ variable: "count", operator: "less_than", value: "2", next: "x" }],
      vars,
    ),
    null,
  );
  assert.equal(
    firstMatchingRule(
      [{ variable: "city", operator: "not_equals", value: "Paris", next: "x" }],
      vars,
    ),
    null,
  );
});

// ---------------------------------------------------------------------------
// Phase 3: AI routing
// ---------------------------------------------------------------------------

const ORDER_FIELD: RequiredField = {
  name: "order_id",
  description: "The customer's order number (4 to 10 digits).",
  type: "custom",
  pattern: "^\\d{4,10}$",
  prompt: "What's your order number?",
  retryPrompt: "Please type the 4 to 10 digit order number.",
};

function orderWorkflow(
  overrides: Partial<WorkflowSnapshot> = {},
): WorkflowSnapshot {
  return workflow({
    id: "wf_order",
    name: "Order status",
    triggerType: "intent",
    triggerDescription:
      "Visitor asks about the status, delivery or shipment of an order.",
    requiredFields: [ORDER_FIELD],
    publishedVersion: 2,
    ...overrides,
  });
}

function orderSteps(): WorkflowStepSnapshot[] {
  return steps(
    {
      key: "status",
      type: "message",
      position: 0,
      config: {
        text: "Order {order_id} is on its way 🚚",
        blocks: [
          { type: "text", text: "Order {order_id} is on its way 🚚" },
          {
            type: "card",
            card: {
              title: "Delivery update",
              text: "Order {order_id} is on its way 🚚",
            },
          },
        ],
      },
      nextKey: "done",
    },
    { key: "done", type: "end", position: 1, config: {} },
  );
}

function pricingWorkflow(
  overrides: Partial<WorkflowSnapshot> = {},
): WorkflowSnapshot {
  return workflow({
    id: "wf_pricing",
    name: "Pricing",
    triggerType: "keyword",
    triggerDescription: "Visitor asks how much the product costs.",
    keywords: ["pricing", "cost", "how much"],
    keywordMode: "contains",
    publishedVersion: 2,
    ...overrides,
  });
}

function pricingSteps(): WorkflowStepSnapshot[] {
  return steps(
    {
      key: "plans",
      type: "message",
      position: 0,
      config: { text: "Plans start at €19/month." },
      nextKey: "done",
    },
    { key: "done", type: "end", position: 1, config: {} },
  );
}

function routedInput(
  message: string,
  options: Partial<WorkflowTurnInput> = {},
): WorkflowTurnInput {
  return {
    botId: BOT,
    contactId: CONTACT,
    channel: "web",
    message,
    isFirstMessage: false,
    history: [],
    systemInstruction: "",
    ...options,
  };
}

function routingLogs(store: MemoryStore) {
  return store.state.logs.filter((entry) => entry.stepKey === "routing");
}

function record(value: unknown): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}

test("keyword matching supports contains and exact modes", () => {
  assert.equal(keywordMatches("How much is it?", "how much", "contains"), true);
  assert.equal(keywordMatches("Order #123 status", "status", "contains"), true);
  assert.equal(keywordMatches("status", "status", "exact"), true);
  assert.equal(keywordMatches("what is the status?", "status", "exact"), false);
  assert.equal(keywordMatches("costume party", "cost", "contains"), false);
  assert.equal(keywordMatches("Pricing?", "pricing", "contains"), true);
});

test("stop/cancel wording is detected cheaply", () => {
  assert.equal(explicitCancelReason("cancel"), "visitor_cancelled");
  assert.equal(explicitCancelReason("Stop please"), "visitor_cancelled");
  assert.equal(explicitCancelReason("never mind"), "visitor_cancelled");
  assert.equal(explicitCancelReason("start over"), "visitor_restarted");
  assert.equal(explicitCancelReason("my order is 12345"), null);
});

test("required values are extracted from the visitor message", () => {
  assert.equal(
    extractFieldFromMessage(ORDER_FIELD, "It's order #12345?"),
    "12345",
  );
  assert.equal(extractFieldFromMessage(ORDER_FIELD, "order ABC"), null);
  assert.equal(
    extractFieldFromMessage(
      { name: "email", type: "email" },
      "my email is Ada@Example.com.",
    ),
    "Ada@Example.com",
  );
  assert.equal(
    extractFieldFromMessage(
      { name: "phone", type: "phone" },
      "call me on +1 (555) 123-4567 please",
    ),
    "+1 (555) 123-4567",
  );
  assert.equal(
    extractFieldFromMessage({ name: "name", type: "name" }, "Ada Lovelace"),
    null,
  );
});

test("keyword triggers start a workflow without calling the AI", async () => {
  const store = new MemoryStore();
  store.addWorkflow(pricingWorkflow(), pricingSteps());

  let aiCalls = 0;
  const outcome = await routeWorkflowTurn(
    store,
    routedInput("How much does the pro plan cost?"),
    {
      resolveIntent: async () => {
        aiCalls += 1;
        return null;
      },
    },
  );

  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;

  assert.equal(aiCalls, 0);
  assert.equal(outcome.result.messages[0].text, "Plans start at €19/month.");
  assert.equal(store.runsFor(CONTACT)[0].workflowId, "wf_pricing");

  const log = routingLogs(store)[0];
  assert.deepEqual(record(log.output), {
    trigger: "keyword",
    workflow: "Pricing",
    keyword: "cost",
    extracted: {},
    missing: [],
  });
});

test("exact keyword mode does not match a phrase inside a sentence", async () => {
  const store = new MemoryStore();
  store.addWorkflow(
    pricingWorkflow({ keywords: ["pricing"], keywordMode: "exact" }),
    pricingSteps(),
  );

  const miss = await routeWorkflowTurn(
    store,
    routedInput("tell me about your pricing please"),
  );
  assert.equal(miss.type, "none");
  assert.equal(store.runsFor(CONTACT).length, 0);

  const hit = await routeWorkflowTurn(store, routedInput("pricing"));
  assert.equal(hit.type, "workflow");
  assert.equal(store.runsFor(CONTACT).length, 1);
});

test("intent routing starts the chosen workflow with extracted fields", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  let received: Record<string, unknown> | null = null;
  const outcome = await routeWorkflowTurn(
    store,
    routedInput("where is my order 12345?", {
      history: [{ role: "user", content: "where is my order 12345?" }],
    }),
    {
      resolveIntent: async (input) => {
        received = {
          workflows: input.workflows.map((entry) => entry.id),
          message: input.message,
        };
        return {
          kind: "workflow",
          workflowId: "wf_order",
          reason: "asks about an order",
          fields: { order_id: "12345" },
        };
      },
    },
  );

  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;

  assert.deepEqual(received, {
    workflows: ["wf_order"],
    message: "where is my order 12345?",
  });
  assert.equal(
    outcome.result.messages[0].text,
    "Order 12345 is on its way 🚚",
  );

  const card = outcome.result.messages[0].blocks.find(
    (block) => block.type === "card",
  );
  assert.ok(card && card.type === "card");
  assert.equal(card.card.text, "Order 12345 is on its way 🚚");

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.status, "completed");
  assert.equal(run.variables.order_id, "12345");

  const log = routingLogs(store)[0];
  const output = record(log.output);
  assert.equal(output.trigger, "intent");
  assert.equal(output.reason, "asks about an order");
  assert.deepEqual(output.extracted, { order_id: "12345" });
  assert.deepEqual(output.missing, []);
});

test("invalid AI-extracted values are dropped and asked instead", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const outcome = await routeWorkflowTurn(
    store,
    routedInput("where is my order 12?"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_order",
        reason: "order status",
        fields: { order_id: "12" },
      }),
    },
  );

  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;

  assert.equal(outcome.result.status, "waiting");
  assert.equal(outcome.result.messages[0].text, "What's your order number?");

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.variables.order_id, undefined);
  assert.equal(run.pendingFields.length, 1);
});

test("missing required fields are asked one by one, then the workflow runs", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const asked = await routeWorkflowTurn(
    store,
    routedInput("what's happening with my delivery?"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_order",
        reason: "delivery question",
        fields: {},
      }),
    },
  );

  assert.equal(asked.type, "workflow");
  if (asked.type !== "workflow") return;
  assert.equal(asked.result.status, "waiting");
  assert.equal(asked.result.messages[0].text, "What's your order number?");

  const answered = await routeWorkflowTurn(store, routedInput("48213"));
  assert.equal(answered.type, "workflow");
  if (answered.type !== "workflow") return;

  assert.equal(answered.result.status, "completed");
  assert.equal(
    answered.result.messages[0].text,
    "Order 48213 is on its way 🚚",
  );

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.status, "completed");
  assert.deepEqual(run.variables, { order_id: "48213" });
  assert.deepEqual(run.pendingFields, []);
});

test("multiple missing required fields are collected in order", async () => {
  const store = new MemoryStore();
  const companyField: RequiredField = {
    name: "company",
    type: "text",
    prompt: "Which company do you work for?",
  };

  store.addWorkflow(
    workflow({
      id: "wf_demo",
      name: "Book a demo",
      triggerType: "intent",
      triggerDescription: "Visitor wants a product demo.",
      requiredFields: [ORDER_FIELD, companyField],
    }),
    steps(
      {
        key: "booked",
        type: "message",
        position: 0,
        config: { text: "Demo booked for order {order_id} at {company}." },
        nextKey: "done",
      },
      { key: "done", type: "end", position: 1, config: {} },
    ),
  );

  const firstAsk = await routeWorkflowTurn(
    store,
    routedInput("I'd like a demo please"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_demo",
        fields: {},
      }),
    },
  );
  assert.equal(firstAsk.type, "workflow");
  if (firstAsk.type !== "workflow") return;
  assert.equal(firstAsk.result.messages[0].text, "What's your order number?");

  const secondAsk = await routeWorkflowTurn(store, routedInput("12345"));
  assert.equal(secondAsk.type, "workflow");
  if (secondAsk.type !== "workflow") return;
  assert.equal(
    secondAsk.result.messages[0].text,
    "Which company do you work for?",
  );

  const done = await routeWorkflowTurn(store, routedInput("Acme Ltd"));
  assert.equal(done.type, "workflow");
  if (done.type !== "workflow") return;
  assert.equal(
    done.result.messages[0].text,
    "Demo booked for order 12345 at Acme Ltd.",
  );
  assert.deepEqual(store.runsFor(CONTACT)[0].variables, {
    order_id: "12345",
    company: "Acme Ltd",
  });
});

test("invalid required-field answers use the short retry prompt", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  await routeWorkflowTurn(store, routedInput("track my order"), {
    resolveIntent: async () => ({
      kind: "workflow",
      workflowId: "wf_order",
      fields: {},
    }),
  });

  const invalid = await routeWorkflowTurn(store, routedInput("abc"));
  assert.equal(invalid.type, "workflow");
  if (invalid.type !== "workflow") return;

  assert.equal(invalid.result.messages[0].kind, "error");
  assert.match(invalid.result.messages[0].text, /4 to 10 digit/);
  assert.doesNotMatch(
    invalid.result.messages[0].text,
    /What's your order number\?/,
  );

  const waiting = store.runsFor(CONTACT)[0];
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.pendingFields.length, 1);
  assert.equal(waiting.variables.order_id, undefined);

  const valid = await routeWorkflowTurn(store, routedInput("123456"));
  assert.equal(valid.type, "workflow");
  if (valid.type !== "workflow") return;
  assert.equal(valid.result.status, "completed");
});

test("required fields reuse Ask validation and saveTo", async () => {
  const store = new MemoryStore();
  const emailField: RequiredField = {
    name: "email",
    type: "email",
    prompt: "What's your email?",
    saveTo: { type: "contact_field", field: "email" },
  };

  store.addWorkflow(
    workflow({
      id: "wf_newsletter",
      name: "Newsletter",
      triggerType: "intent",
      triggerDescription: "Visitor wants to subscribe to the newsletter.",
      requiredFields: [emailField],
    }),
    steps(
      {
        key: "thanks",
        type: "message",
        position: 0,
        config: { text: "Subscribed as {email}." },
        nextKey: "done",
      },
      { key: "done", type: "end", position: 1, config: {} },
    ),
  );

  const invalid = await routeWorkflowTurn(
    store,
    routedInput("add me to the newsletter"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_newsletter",
        fields: { email: "not-an-email" },
      }),
    },
  );

  assert.equal(invalid.type, "workflow");
  if (invalid.type !== "workflow") return;
  assert.equal(invalid.result.messages[0].text, "What's your email?");

  const valid = await routeWorkflowTurn(
    store,
    routedInput("Ada@Example.com"),
  );

  assert.equal(valid.type, "workflow");
  if (valid.type !== "workflow") return;
  assert.equal(valid.result.contactUpdated, true);
  assert.equal(
    valid.result.messages[0].text,
    "Subscribed as Ada@Example.com.",
  );

  assert.deepEqual(store.state.contactSaves, [
    {
      contactId: CONTACT,
      target: { type: "contact_field", field: "email" },
      value: "Ada@Example.com",
    },
  ]);
});

test("cancel stops the active run and routes the message again", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);
  store.addWorkflow(orderWorkflow(), orderSteps());
  await turn(store, "hello", true);

  let routedMessage = "";
  const outcome = await routeWorkflowTurn(store, routedInput("cancel"), {
    resolveIntent: async (input): Promise<IntentRouteDecision> => {
      routedMessage = input.message;
      return {
        kind: "answer",
        text: "No problem — what would you like to do?",
        parts: [{ text: "No problem — what would you like to do?" }],
        tokensIn: 12,
        tokensOut: 8,
      };
    },
  });

  assert.equal(outcome.type, "answer");
  if (outcome.type !== "answer") return;
  assert.equal(outcome.answer.text, "No problem — what would you like to do?");
  assert.equal(routedMessage, "cancel");

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.status, "cancelled");
  assert.equal(run.endReason, "visitor_cancelled");
  assert.equal(await store.findActiveRun(CONTACT), null);

  const escape = routingLogs(store).find(
    (entry) => record(entry.output).cancelled === true,
  );
  assert.ok(escape);
  assert.equal(record(escape.output).trigger, "escape");
  assert.equal(record(escape.output).reason, "visitor_cancelled");
});

test("cancel still confirms when the AI quota is exhausted", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);
  store.addWorkflow(orderWorkflow(), orderSteps());
  await turn(store, "hello", true);

  const outcome = await routeWorkflowTurn(store, routedInput("cancel"), {
    resolveIntent: async () => {
      throw Object.assign(new Error("quota exceeded"), { status: 429 });
    },
  });

  assert.equal(outcome.type, "answer");
  if (outcome.type !== "answer") return;
  assert.match(outcome.answer.text, /stopped that/i);

  const run = store.runsFor(CONTACT)[0];
  assert.equal(run.status, "cancelled");
  assert.equal(await store.findActiveRun(CONTACT), null);
});

test("a clear topic change cancels the run and starts another workflow", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);
  store.addWorkflow(orderWorkflow(), orderSteps());

  await turn(store, "hello", true);

  let askedQuestion = "";
  const deps: WorkflowTurnDeps = {
    checkTopicChange: async (input) => {
      askedQuestion = input.question;
      return { cancel: true, reason: "wants order status" };
    },
    resolveIntent: async () => ({
      kind: "workflow",
      workflowId: "wf_order",
      reason: "wants order status",
      fields: { order_id: "998877" },
    }),
  };

  const outcome = await routeWorkflowTurn(
    store,
    routedInput("actually, where is my order 998877?"),
    deps,
  );

  assert.equal(askedQuestion, "What's your name?");
  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;

  assert.equal(
    outcome.result.messages[0].text,
    "Order 998877 is on its way 🚚",
  );

  const runs = store.runsFor(CONTACT);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].status, "cancelled");
  assert.equal(runs[1].workflowId, "wf_order");
  assert.equal(runs[1].status, "completed");
});

test("a valid answer is never mistaken for a topic change", async () => {
  const store = new MemoryStore();
  seedGettingStarted(store);
  await turn(store, "hello", true);

  let topicChecks = 0;
  const outcome = await routeWorkflowTurn(store, routedInput("Ada Lovelace"), {
    checkTopicChange: async () => {
      topicChecks += 1;
      return { cancel: true };
    },
  });

  assert.equal(topicChecks, 0);
  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;
  assert.equal(
    outcome.result.messages.at(-1)?.text,
    "Thanks Ada Lovelace! What's your email?",
  );
  assert.equal(store.runsFor(CONTACT)[0].status, "waiting");
});

test("falls back to the normal answer when no workflow matches", async () => {
  const store = new MemoryStore();

  // No routable workflows at all: the AI router is not even called.
  let calls = 0;
  const none = await routeWorkflowTurn(store, routedInput("hello"), {
    resolveIntent: async () => {
      calls += 1;
      return null;
    },
  });
  assert.equal(none.type, "none");
  assert.equal(calls, 0);

  // Intent workflows exist but the model answers normally.
  store.addWorkflow(orderWorkflow(), orderSteps());
  const answered = await routeWorkflowTurn(
    store,
    routedInput("what are your opening hours?"),
    {
      resolveIntent: async () => ({
        kind: "answer",
        text: "We're open 9 to 5.",
        parts: [{ text: "We're open 9 to 5." }],
        tokensIn: 4,
        tokensOut: 5,
      }),
    },
  );

  assert.equal(answered.type, "answer");
  if (answered.type !== "answer") return;
  assert.equal(answered.answer.text, "We're open 9 to 5.");
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("a quota-limited AI router reports unavailable instead of failing twice", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const outcome = await routeWorkflowTurn(
    store,
    routedInput("where is my order?"),
    {
      resolveIntent: async () => {
        throw Object.assign(new Error("quota exceeded"), { status: 429 });
      },
    },
  );

  assert.deepEqual(outcome, { type: "unavailable", reason: "quota" });
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("other AI router failures fall back to the normal answer", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const outcome = await routeWorkflowTurn(
    store,
    routedInput("where is my order?"),
    {
      resolveIntent: async () => {
        throw new Error("network down");
      },
    },
  );

  assert.equal(outcome.type, "none");
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("never starts a disabled or foreign workflow the AI names", async () => {
  const store = new MemoryStore();

  // Disabled workflow: not routable, so the router is not called at all.
  store.addWorkflow(
    orderWorkflow({ id: "wf_off", active: false }),
    orderSteps(),
  );
  const disabled = await routeWorkflowTurn(
    store,
    routedInput("where is my order?"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_off",
        fields: { order_id: "12345" },
      }),
    },
  );
  assert.equal(disabled.type, "none");
  assert.equal(store.runsFor(CONTACT).length, 0);

  // Another bot's workflow is filtered by the store as well.
  store.addWorkflow(
    orderWorkflow({ id: "wf_foreign", botId: "other_bot" }),
    orderSteps(),
  );
  const foreign = await routeWorkflowTurn(
    store,
    routedInput("where is my order?"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_foreign",
        fields: { order_id: "12345" },
      }),
    },
  );
  assert.equal(foreign.type, "none");
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("an unknown workflow id from the AI starts nothing", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const outcome = await routeWorkflowTurn(
    store,
    routedInput("where is my order?"),
    {
      resolveIntent: async () => ({
        kind: "workflow",
        workflowId: "wf_invented",
        fields: { order_id: "12345" },
      }),
    },
  );

  assert.equal(outcome.type, "none");
  assert.equal(store.runsFor(CONTACT).length, 0);
});

test("button-triggered workflows also collect required fields", async () => {
  const store = new MemoryStore();
  store.addWorkflow(orderWorkflow(), orderSteps());

  const started = await startWorkflow(store, {
    botId: BOT,
    contactId: CONTACT,
    channel: "web",
    workflowId: "wf_order",
  });

  assert.ok(started);
  assert.equal(started.status, "waiting");
  assert.equal(started.messages[0].text, "What's your order number?");

  const log = routingLogs(store)[0];
  assert.equal(record(log.output).trigger, "button");

  const completed = await routeWorkflowTurn(store, routedInput("555444"));
  assert.equal(completed.type, "workflow");
  if (completed.type !== "workflow") return;
  assert.equal(completed.result.status, "completed");
});

test("conversation-start workflows still begin immediately", async () => {
  const store = new MemoryStore();
  store.addWorkflow(
    workflow({
      requiredFields: [{ name: "name", type: "name" }],
    }),
    steps(
      {
        key: "hello",
        type: "message",
        position: 0,
        config: { text: "Welcome!" },
        nextKey: "done",
      },
      { key: "done", type: "end", position: 1, config: {} },
    ),
  );

  const outcome = await routeWorkflowTurn(store, {
    ...routedInput("hi"),
    isFirstMessage: true,
  });

  assert.equal(outcome.type, "workflow");
  if (outcome.type !== "workflow") return;
  assert.equal(outcome.result.messages[0].text, "Welcome!");
  assert.equal(store.runsFor(CONTACT)[0].pendingFields.length, 0);
});
