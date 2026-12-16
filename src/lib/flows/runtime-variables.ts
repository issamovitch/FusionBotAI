import "server-only";

import { businessHoursStatus } from "@/lib/business-hours";
import { db } from "@/lib/db";
import {
  contactFieldPatch,
  resolveVariables,
  type VariableContext,
} from "@/lib/flows/variables";

export type RuntimeContact = {
  id: string;
  botId: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  country: string | null;
};

export type RuntimeAttribute = {
  id: string;
  key: string;
  name: string;
  value: string;
};

export type RuntimeBotVariable = {
  id: string;
  key: string;
  name: string;
  value: string;
};

export type FlowRuntime = {
  botId: string;
  botName: string;
  /** Bot persona/system instructions, used by AI nodes. */
  instructions: string;
  /** Agency owner email, used by Send email / Handoff. */
  ownerEmail: string | null;
  contact: RuntimeContact;
  attributes: RuntimeAttribute[];
  botVariables: RuntimeBotVariable[];
  /** Run-scoped values. */
  flowVariables: Record<string, unknown>;
  /** Business-hours result exposed as `{is_open}` (yes/no). */
  isOpen: boolean;
  now: Date;
  /** Test chat must never send real email or create real checkouts. */
  isTest: boolean;
  /** Set when a contact/attribute write happened. */
  contactUpdated: boolean;
};

export async function loadFlowRuntime({
  botId,
  botName,
  instructions = "",
  ownerEmail = null,
  contact,
  isTest = false,
}: {
  botId: string;
  botName: string;
  instructions?: string;
  ownerEmail?: string | null;
  contact: RuntimeContact;
  isTest?: boolean;
}): Promise<FlowRuntime> {
  const now = new Date();
  const [attributes, botVariables, botSettings] = await Promise.all([
    db.contactAttribute.findMany({
      where: { botId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        key: true,
        name: true,
        values: {
          where: { contactId: contact.id },
          select: { value: true },
          take: 1,
        },
      },
    }),
    db.botVariable.findMany({
      where: { botId },
      orderBy: { createdAt: "asc" },
      select: { id: true, key: true, name: true, value: true },
    }),
    db.bot.findUnique({
      where: { id: botId },
      select: { businessHours: true },
    }),
  ]);

  return {
    botId,
    botName,
    instructions,
    ownerEmail,
    contact,
    attributes: attributes.map((attribute) => ({
      id: attribute.id,
      key: attribute.key,
      name: attribute.name,
      value: attribute.values[0]?.value ?? "",
    })),
    botVariables,
    flowVariables: {},
    isOpen: businessHoursStatus(botSettings?.businessHours, now).isOpen,
    now,
    isTest,
    contactUpdated: false,
  };
}

export function runtimeVariables(runtime: FlowRuntime): Record<string, string> {
  const context: VariableContext = {
    botName: runtime.botName,
    contact: runtime.contact,
    attributes: runtime.attributes,
    botVariables: runtime.botVariables,
    flowVariables: runtime.flowVariables,
    isOpen: runtime.isOpen,
    now: runtime.now,
  };
  return resolveVariables(context);
}

/**
 * Stores one value in the variable it belongs to.
 *
 * Contact fields and custom attributes also update the contact (and flag it
 * for the live dashboard). Bot variables are shared; unknown keys become flow
 * variables for the current run.
 */
export async function writeRuntimeVariable(
  runtime: FlowRuntime,
  variable: string,
  value: string,
): Promise<void> {
  const key = variable.trim();
  if (!key) return;

  const contactPatch = contactFieldPatch(key, value);
  if (Object.keys(contactPatch).length > 0) {
    await db.contact.update({
      where: { id: runtime.contact.id },
      data: contactPatch,
    });
    runtime.contact = { ...runtime.contact, ...contactPatch };
    runtime.contactUpdated = true;
    return;
  }

  const attribute = runtime.attributes.find((entry) => entry.key === key);
  if (attribute) {
    await db.contactAttributeValue.upsert({
      where: {
        contactId_attributeId: {
          contactId: runtime.contact.id,
          attributeId: attribute.id,
        },
      },
      create: {
        contactId: runtime.contact.id,
        attributeId: attribute.id,
        value,
      },
      update: { value },
    });
    attribute.value = value;
    runtime.contactUpdated = true;
    return;
  }

  const botVariable = runtime.botVariables.find((entry) => entry.key === key);
  if (botVariable) {
    await db.botVariable.update({
      where: { id: botVariable.id },
      data: { value },
    });
    botVariable.value = value;
    return;
  }

  runtime.flowVariables[key] = value;
}
