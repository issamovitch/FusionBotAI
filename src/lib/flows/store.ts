import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { flowsUsingVariable, listFlowVariableKeys } from "@/lib/flows/references";
import {
  CONTACT_FIELDS,
  SYSTEM_VARIABLES,
  normalizeVariableName,
  variableKeyFromName,
} from "@/lib/flows/variables";

export type ContactAttributeRow = {
  id: string;
  name: string;
  key: string;
  type: string;
};

export type BotVariableRow = {
  id: string;
  name: string;
  key: string;
  value: string;
};

export type VariablesData = {
  attributes: ContactAttributeRow[];
  botVariables: BotVariableRow[];
};

export type VariableWriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 404 | 409; error: string; usedBy?: string[] };

const ATTRIBUTE_SELECT = {
  id: true,
  name: true,
  key: true,
  type: true,
} as const;

const BOT_VARIABLE_SELECT = {
  id: true,
  name: true,
  key: true,
  value: true,
} as const;

type Definition = {
  key: string;
  name: string;
  kind: string;
};

function reservedDefinitions(): Definition[] {
  return [
    ...CONTACT_FIELDS.map((field) => ({
      key: field.key,
      name: field.label,
      kind: "contact field",
    })),
    ...SYSTEM_VARIABLES.map((variable) => ({
      key: variable.key,
      name: variable.label,
      kind: "system variable",
    })),
  ];
}

function conflictMessage(candidateName: string, existing: Definition): string {
  return `“${candidateName}” conflicts with ${existing.kind} “${existing.name}” ({${existing.key}}). Choose another name.`;
}

/**
 * Variable names are unique per bot across contact fields, system variables,
 * custom attributes, bot variables and flow variables.
 */
async function findConflict(
  botId: string,
  candidate: { key: string; name: string },
  options: { excludeAttributeId?: string; excludeBotVariableId?: string } = {},
): Promise<string | null> {
  const [attributes, botVariables, flowKeys] = await Promise.all([
    db.contactAttribute.findMany({
      where: {
        botId,
        ...(options.excludeAttributeId
          ? { id: { not: options.excludeAttributeId } }
          : {}),
      },
      select: { name: true, key: true },
    }),
    db.botVariable.findMany({
      where: {
        botId,
        ...(options.excludeBotVariableId
          ? { id: { not: options.excludeBotVariableId } }
          : {}),
      },
      select: { name: true, key: true },
    }),
    listFlowVariableKeys(botId),
  ]);

  const definitions: Definition[] = [
    ...reservedDefinitions(),
    ...attributes.map((attribute) => ({ ...attribute, kind: "custom attribute" })),
    ...botVariables.map((variable) => ({ ...variable, kind: "bot variable" })),
    ...flowKeys.map((key) => ({ key, name: key, kind: "flow variable" })),
  ];

  const wantedKey = candidate.key.toLowerCase();
  const wantedName = normalizeVariableName(candidate.name);

  const conflict = definitions.find((definition) => {
    const takenKey = definition.key.toLowerCase();
    const takenName = normalizeVariableName(definition.name);
    return (
      wantedKey === takenKey ||
      wantedKey === takenName ||
      wantedName === takenKey ||
      wantedName === takenName
    );
  });

  return conflict ? conflictMessage(candidate.name, conflict) : null;
}

function isUniqueError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function listVariables(botId: string): Promise<VariablesData> {
  const [attributes, botVariables] = await Promise.all([
    db.contactAttribute.findMany({
      where: { botId },
      orderBy: { createdAt: "asc" },
      select: ATTRIBUTE_SELECT,
    }),
    db.botVariable.findMany({
      where: { botId },
      orderBy: { createdAt: "asc" },
      select: BOT_VARIABLE_SELECT,
    }),
  ]);

  return { attributes, botVariables };
}

export async function createContactAttribute(
  botId: string,
  input: { name: string; type: string },
): Promise<VariableWriteResult<ContactAttributeRow>> {
  const name = input.name.trim();
  const key = variableKeyFromName(name);

  const conflict = await findConflict(botId, { key, name });
  if (conflict) return { ok: false, status: 409, error: conflict };

  try {
    const attribute = await db.contactAttribute.create({
      data: { botId, name, key, type: input.type },
      select: ATTRIBUTE_SELECT,
    });
    return { ok: true, value: attribute };
  } catch (error) {
    if (isUniqueError(error)) {
      return {
        ok: false,
        status: 409,
        error: "A variable with that name already exists. Choose another name.",
      };
    }
    throw error;
  }
}

export async function updateContactAttribute(
  botId: string,
  attributeId: string,
  patch: { name?: string; type?: string },
): Promise<VariableWriteResult<ContactAttributeRow>> {
  const existing = await db.contactAttribute.findFirst({
    where: { id: attributeId, botId },
    select: { id: true, key: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Variable not found." };
  }

  if (patch.name !== undefined) {
    const name = patch.name.trim();
    const conflict = await findConflict(
      botId,
      { key: existing.key, name },
      { excludeAttributeId: attributeId },
    );
    if (conflict) return { ok: false, status: 409, error: conflict };
  }

  try {
    const attribute = await db.contactAttribute.update({
      where: { id: attributeId },
      data: {
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
      },
      select: ATTRIBUTE_SELECT,
    });
    return { ok: true, value: attribute };
  } catch (error) {
    if (isUniqueError(error)) {
      return {
        ok: false,
        status: 409,
        error: "A variable with that name already exists. Choose another name.",
      };
    }
    throw error;
  }
}

export async function deleteContactAttribute(
  botId: string,
  attributeId: string,
  force = false,
): Promise<VariableWriteResult<null>> {
  const existing = await db.contactAttribute.findFirst({
    where: { id: attributeId, botId },
    select: { id: true, key: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Variable not found." };
  }

  const usedBy = await flowsUsingVariable(botId, existing.key);
  if (usedBy.length > 0 && !force) {
    return {
      ok: false,
      status: 409,
      error: "This variable is used by a flow.",
      usedBy,
    };
  }

  await db.contactAttribute.delete({ where: { id: attributeId } });
  return { ok: true, value: null };
}

export async function createBotVariable(
  botId: string,
  input: { name: string; value: string },
): Promise<VariableWriteResult<BotVariableRow>> {
  const name = input.name.trim();
  const key = variableKeyFromName(name);

  const conflict = await findConflict(botId, { key, name });
  if (conflict) return { ok: false, status: 409, error: conflict };

  try {
    const variable = await db.botVariable.create({
      data: { botId, name, key, value: input.value },
      select: BOT_VARIABLE_SELECT,
    });
    return { ok: true, value: variable };
  } catch (error) {
    if (isUniqueError(error)) {
      return {
        ok: false,
        status: 409,
        error: "A variable with that name already exists. Choose another name.",
      };
    }
    throw error;
  }
}

export async function updateBotVariable(
  botId: string,
  variableId: string,
  patch: { name?: string; value?: string },
): Promise<VariableWriteResult<BotVariableRow>> {
  const existing = await db.botVariable.findFirst({
    where: { id: variableId, botId },
    select: { id: true, key: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Variable not found." };
  }

  if (patch.name !== undefined) {
    const name = patch.name.trim();
    const conflict = await findConflict(
      botId,
      { key: existing.key, name },
      { excludeBotVariableId: variableId },
    );
    if (conflict) return { ok: false, status: 409, error: conflict };
  }

  try {
    const variable = await db.botVariable.update({
      where: { id: variableId },
      data: {
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.value !== undefined ? { value: patch.value } : {}),
      },
      select: BOT_VARIABLE_SELECT,
    });
    return { ok: true, value: variable };
  } catch (error) {
    if (isUniqueError(error)) {
      return {
        ok: false,
        status: 409,
        error: "A variable with that name already exists. Choose another name.",
      };
    }
    throw error;
  }
}

export async function deleteBotVariable(
  botId: string,
  variableId: string,
  force = false,
): Promise<VariableWriteResult<null>> {
  const existing = await db.botVariable.findFirst({
    where: { id: variableId, botId },
    select: { id: true, key: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Variable not found." };
  }

  const usedBy = await flowsUsingVariable(botId, existing.key);
  if (usedBy.length > 0 && !force) {
    return {
      ok: false,
      status: 409,
      error: "This variable is used by a flow.",
      usedBy,
    };
  }

  await db.botVariable.delete({ where: { id: variableId } });
  return { ok: true, value: null };
}
