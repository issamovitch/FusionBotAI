import "server-only";

import { Prisma } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";

import { db } from "@/lib/db";
import {
  copyBotUploads,
  deleteBotUploads,
} from "@/lib/flows/uploads";

function copyName(name: string): string {
  const suffix = " (copy)";
  const base = name.trim() || "Chatbot";
  return `${base.slice(0, 80 - suffix.length)}${suffix}`;
}

function remapValue(
  value: unknown,
  sourceBotId: string,
  targetBotId: string,
  flowIds: Map<string, string>,
): unknown {
  if (typeof value === "string") {
    let next = value;
    const oldUploadPrefix = `/uploads/${sourceBotId}/`;
    if (next.includes(oldUploadPrefix)) {
      next = next.split(oldUploadPrefix).join(`/uploads/${targetBotId}/`);
    }
    for (const [oldId, newId] of flowIds) {
      if (oldId && next.includes(oldId)) {
        next = next.split(oldId).join(newId);
      }
    }
    return next;
  }
  if (Array.isArray(value)) {
    return value.map((entry) =>
      remapValue(entry, sourceBotId, targetBotId, flowIds),
    );
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = remapValue(entry, sourceBotId, targetBotId, flowIds);
    }
    return output;
  }
  return value;
}

export type DuplicateBotResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

/**
 * Copies configuration, style/custom CSS, menu, business hours, greeting,
 * flows (with drafts), variables and uploaded files. Never copies contacts,
 * conversations, logs, API keys, Stripe webhook, magic links or allowed
 * domains. The new bot starts inactive.
 */
export async function duplicateBot(sourceBotId: string): Promise<DuplicateBotResult> {
  const source = await db.bot.findUnique({
    where: { id: sourceBotId },
    include: {
      flows: {
        orderBy: { createdAt: "asc" },
        include: {
          steps: {
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          },
          draft: true,
        },
      },
      contactAttributes: { orderBy: { createdAt: "asc" } },
      botVariables: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!source) return { ok: false, error: "Chatbot not found" };

  const newBotId = randomUUID();
  const publicId = randomBytes(9).toString("base64url");
  const flowIds = new Map<string, string>();
  for (const flow of source.flows) {
    flowIds.set(flow.id, randomUUID());
  }

  try {
    await db.$transaction(
      async (tx) => {
        await tx.bot.create({
          data: {
            id: newBotId,
            agencyId: source.agencyId,
            name: copyName(source.name),
            publicId,
            status: "ready",
            active: false,
            welcomeMessage: source.welcomeMessage,
            color: source.color,
            avatarUrl: source.avatarUrl,
            sourceUrl: source.sourceUrl,
            systemPrompt: source.systemPrompt,
            language: source.language,
            dialect: source.dialect,
            aiProvider: source.aiProvider,
            model: source.model,
            aiAccess: source.aiAccess,
            // API keys, Stripe webhook and voice key are intentionally omitted.
            elevenlabsVoiceId: source.elevenlabsVoiceId,
            elevenlabsTtsEnabled: source.elevenlabsTtsEnabled,
            elevenlabsSttEnabled: source.elevenlabsSttEnabled,
            themeMode: source.themeMode,
            themeFont: source.themeFont,
            themeSubtitle: source.themeSubtitle,
            launcherIconUrl: source.launcherIconUrl,
            launcherPosition: source.launcherPosition,
            themeCorners: source.themeCorners,
            themeSize: source.themeSize,
            customCss: source.customCss,
            instructions: source.instructions,
            fallbackMessage: source.fallbackMessage,
            temperature: source.temperature,
            maxOutputTokens: source.maxOutputTokens,
            messageHistoryLength: source.messageHistoryLength,
            menuConfig: remapValue(
              source.menuConfig,
              source.id,
              newBotId,
              flowIds,
            ) as Prisma.InputJsonValue,
            businessHours: source.businessHours as Prisma.InputJsonValue,
            proactiveGreeting:
              source.proactiveGreeting as Prisma.InputJsonValue,
            allowedDomains: [],
          },
        });

        if (source.contactAttributes.length > 0) {
          await tx.contactAttribute.createMany({
            data: source.contactAttributes.map((attribute) => ({
              id: randomUUID(),
              botId: newBotId,
              name: attribute.name,
              key: attribute.key,
              type: attribute.type,
            })),
          });
        }

        if (source.botVariables.length > 0) {
          await tx.botVariable.createMany({
            data: source.botVariables.map((variable) => ({
              id: randomUUID(),
              botId: newBotId,
              name: variable.name,
              key: variable.key,
              value: variable.value,
            })),
          });
        }

        for (const flow of source.flows) {
          const newFlowId = flowIds.get(flow.id);
          if (!newFlowId) continue;

          await tx.flow.create({
            data: {
              id: newFlowId,
              botId: newBotId,
              name: flow.name,
              active: flow.active,
              triggerType: flow.triggerType,
              triggerName: flow.triggerName,
              triggerDescription: flow.triggerDescription,
              triggerParameters: remapValue(
                flow.triggerParameters,
                source.id,
                newBotId,
                flowIds,
              ) as Prisma.InputJsonValue,
              entryKey: flow.entryKey,
              startX: flow.startX,
              startY: flow.startY,
            },
          });

          if (flow.steps.length > 0) {
            await tx.flowStep.createMany({
              data: flow.steps.map((step) => ({
                flowId: newFlowId,
                key: step.key,
                type: step.type,
                position: step.position,
                x: step.x,
                y: step.y,
                config: remapValue(
                  step.config,
                  source.id,
                  newBotId,
                  flowIds,
                ) as Prisma.InputJsonValue,
                nextKey: step.nextKey,
                branches:
                  step.branches === null
                    ? Prisma.DbNull
                    : (remapValue(
                        step.branches,
                        source.id,
                        newBotId,
                        flowIds,
                      ) as Prisma.InputJsonValue),
              })),
            });
          }

          if (flow.draft) {
            await tx.flowDraft.create({
              data: {
                flowId: newFlowId,
                name: flow.draft.name,
                triggerType: flow.draft.triggerType,
                triggerName: flow.draft.triggerName,
                triggerDescription: flow.draft.triggerDescription,
                triggerParameters: remapValue(
                  flow.draft.triggerParameters,
                  source.id,
                  newBotId,
                  flowIds,
                ) as Prisma.InputJsonValue,
                entryKey: flow.draft.entryKey,
                startX: flow.draft.startX,
                startY: flow.draft.startY,
                steps: remapValue(
                  flow.draft.steps,
                  source.id,
                  newBotId,
                  flowIds,
                ) as Prisma.InputJsonValue,
              },
            });
          }
        }
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    await copyBotUploads(source.id, newBotId);
    return { ok: true, id: newBotId };
  } catch (error) {
    await db.bot.delete({ where: { id: newBotId } }).catch(() => undefined);
    await deleteBotUploads(newBotId).catch(() => undefined);
    console.error(
      "[chatbots] Could not duplicate chatbot:",
      error instanceof Error ? error.message : "unknown error",
    );
    return { ok: false, error: "Could not duplicate this chatbot." };
  }
}
