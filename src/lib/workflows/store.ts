import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { TEST_CHANNEL, TEST_VISITOR_ID } from "@/lib/workflows/diagnostics";
import { parseRequiredFields } from "@/lib/workflows/required-fields";
import type {
  ContactSaveTarget,
  RunSnapshot,
  WorkflowSnapshot,
  WorkflowStore,
} from "@/lib/workflows/types";

function asVariables(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringRecord(value: Prisma.JsonValue | null): Record<string, string> {
  const source = asVariables(value);
  const output: Record<string, string> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (typeof entry === "string") output[key] = entry;
  }
  return output;
}

function asStringArray(value: Prisma.JsonValue | null): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 50);
}

const WORKFLOW_SELECT = {
  id: true,
  botId: true,
  name: true,
  triggerType: true,
  triggerDescription: true,
  keywords: true,
  keywordMode: true,
  requiredFields: true,
  active: true,
} as const;

type WorkflowRecord = Prisma.WorkflowGetPayload<{ select: typeof WORKFLOW_SELECT }>;

function toWorkflowSnapshot(row: WorkflowRecord): WorkflowSnapshot {
  return {
    id: row.id,
    botId: row.botId,
    name: row.name,
    triggerType: row.triggerType,
    triggerDescription: row.triggerDescription,
    keywords: asStringArray(row.keywords),
    keywordMode: row.keywordMode,
    requiredFields: parseRequiredFields(row.requiredFields),
    active: row.active,
  };
}

/** Prisma-backed store used by the live chat route. */
export const prismaWorkflowStore: WorkflowStore = {
  async findActiveRun(contactId) {
    const row = await db.workflowRun.findFirst({
      where: { contactId, status: { in: ["running", "waiting"] } },
      orderBy: { lastActivityAt: "desc" },
    });
    if (!row) return null;

    return {
      id: row.id,
      workflowId: row.workflowId,
      botId: row.botId,
      contactId: row.contactId,
      channel: row.channel,
      status: row.status,
      currentStepKey: row.currentStepKey,
      variables: asVariables(row.variables),
      pendingFields: parseRequiredFields(row.pendingFields),
    } satisfies RunSnapshot;
  },

  async findWorkflow(workflowId) {
    const row = await db.workflow.findUnique({
      where: { id: workflowId },
      select: WORKFLOW_SELECT,
    });
    return row ? toWorkflowSnapshot(row) : null;
  },

  async findTriggerWorkflow(botId, trigger) {
    const row = await db.workflow.findFirst({
      where: {
        botId,
        triggerType: trigger,
        active: true,
        // A flow without steps cannot start; the builder saves one at a time.
        steps: { some: {} },
      },
      orderBy: { updatedAt: "desc" },
      select: WORKFLOW_SELECT,
    });
    return row ? toWorkflowSnapshot(row) : null;
  },

  async listRoutableWorkflows(botId) {
    const rows = await db.workflow.findMany({
      where: {
        botId,
        active: true,
        triggerType: { in: ["keyword", "intent"] },
        steps: { some: {} },
      },
      // Creation order keeps keyword precedence stable and predictable.
      orderBy: { createdAt: "asc" },
      select: WORKFLOW_SELECT,
    });
    return rows.map(toWorkflowSnapshot);
  },

  async getSteps(workflowId) {
    const rows = await db.workflowStep.findMany({
      where: { workflowId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: {
        key: true,
        type: true,
        position: true,
        config: true,
        nextKey: true,
        branches: true,
      },
    });

    return rows.map((row) => ({
      ...row,
      config: asVariables(row.config),
    }));
  },

  async createRun({ workflow, botId, contactId, channel, variables, pendingFields }) {
    const row = await db.workflowRun.create({
      data: {
        workflowId: workflow.id,
        botId,
        contactId,
        channel,
        status: "running",
        variables: (variables ?? {}) as Prisma.InputJsonValue,
        pendingFields: (pendingFields ?? []) as Prisma.InputJsonValue,
      },
    });

    return {
      id: row.id,
      workflowId: row.workflowId,
      botId: row.botId,
      contactId: row.contactId,
      channel: row.channel,
      status: row.status,
      currentStepKey: row.currentStepKey,
      variables: asVariables(row.variables),
      pendingFields: parseRequiredFields(row.pendingFields),
    } satisfies RunSnapshot;
  },

  async updateRun(runId, patch) {
    await db.workflowRun.update({
      where: { id: runId },
      data: {
        status: patch.status,
        currentStepKey: patch.currentStepKey,
        variables:
          patch.variables === undefined
            ? undefined
            : (patch.variables as Prisma.InputJsonValue),
        pendingFields:
          patch.pendingFields === undefined
            ? undefined
            : (patch.pendingFields as Prisma.InputJsonValue),
        endReason: patch.endReason,
        completedAt: patch.completedAt,
        lastActivityAt: patch.lastActivityAt,
      },
    });
  },

  async log(entry) {
    await db.runLog.create({
      data: {
        runId: entry.runId,
        stepKey: entry.stepKey ?? null,
        stepType: entry.stepType ?? null,
        input:
          entry.input === undefined
            ? undefined
            : (entry.input as Prisma.InputJsonValue),
        output:
          entry.output === undefined
            ? undefined
            : (entry.output as Prisma.InputJsonValue),
        error: entry.error ?? null,
      },
    });
  },

  async saveContactAnswer(
    contactId: string,
    target: ContactSaveTarget,
    value: string,
  ) {
    if (target.type === "contact_field") {
      const contact = await db.contact.findUnique({
        where: { id: contactId },
        select: { id: true },
      });
      if (!contact) return false;

      await db.contact.update({
        where: { id: contactId },
        data: {
          [target.field]:
            target.field === "email" ? value.toLowerCase() : value,
        } as Prisma.ContactUpdateInput,
      });
      return true;
    }

    const contact = await db.contact.findUnique({
      where: { id: contactId },
      select: { botId: true, customFields: true },
    });
    if (!contact) return false;

    // Attributes belong to a bot; never let a run write another bot's field.
    const attribute = await db.contactAttribute.findFirst({
      where: { id: target.attributeId, botId: contact.botId },
      select: { id: true, type: true },
    });
    if (!attribute) return false;

    const customFields = asStringRecord(contact.customFields);
    customFields[attribute.id] =
      attribute.type === "email" ? value.toLowerCase() : value;

    await db.contact.update({
      where: { id: contactId },
      data: { customFields: customFields as Prisma.InputJsonValue },
    });
    return true;
  },
};

// ---------------------------------------------------------------------------
// Test chat (phase 5)
// ---------------------------------------------------------------------------

/**
 * One reusable contact per bot for the dashboard test chat. It never appears in
 * the Contacts tab and never receives realtime broadcasts.
 */
export async function ensureTestContact(botId: string): Promise<string> {
  const now = new Date();
  const contact = await db.contact.upsert({
    where: {
      botId_channel_visitorId: {
        botId,
        channel: TEST_CHANNEL,
        visitorId: TEST_VISITOR_ID,
      },
    },
    create: {
      botId,
      channel: TEST_CHANNEL,
      visitorId: TEST_VISITOR_ID,
      firstName: "Test",
      language: "en",
      firstSeen: now,
      lastSeen: now,
    },
    update: { lastSeen: now },
    select: { id: true },
  });
  return contact.id;
}

/**
 * Starts a fresh test conversation: every run (and its RunLog timeline) and
 * every message of the test contact is removed. The contact row is kept so the
 * next test starts instantly.
 */
export async function resetTestConversation(botId: string): Promise<void> {
  const contact = await db.contact.findFirst({
    where: {
      botId,
      channel: TEST_CHANNEL,
      visitorId: TEST_VISITOR_ID,
    },
    select: { id: true },
  });
  if (!contact) return;

  await db.$transaction([
    db.workflowRun.deleteMany({ where: { contactId: contact.id } }),
    db.message.deleteMany({ where: { contactId: contact.id } }),
  ]);
}
