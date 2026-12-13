import {
  firstMatchingRule,
  interpolate,
  interpolateBlocks,
  stepBranches,
  textFromBlocks,
  validateAnswer,
} from "@/lib/workflows/logic";
import {
  requiredFieldAsAskConfig,
  sanitizeRequiredValues,
  type RequiredField,
} from "@/lib/workflows/required-fields";
import {
  aiErrorStatus,
  explicitCancelReason,
  extractRequiredFields,
  fieldPrompt,
  findKeywordWorkflow,
  missingRequiredFields,
} from "@/lib/workflows/routing";
import type {
  AskStepConfig,
  ContactFieldName,
  ContactSaveTarget,
  EndStepConfig,
  EngineAnswer,
  EngineResult,
  GotoStepConfig,
  MessageStepConfig,
  OutboundMessage,
  RunSnapshot,
  WorkflowBlock,
  WorkflowHistoryEntry,
  WorkflowRunStatus,
  WorkflowSnapshot,
  WorkflowStepSnapshot,
  WorkflowStore,
  WorkflowTurnDeps,
  WorkflowTurnOutcome,
} from "@/lib/workflows/types";

/** Safety net against loops inside a single turn. */
const MAX_STEPS_PER_TURN = 50;
/** How many "go to workflow" hops one turn may chain. */
const MAX_GOTO_DEPTH = 5;
const CONTACT_FIELDS: readonly ContactFieldName[] = [
  "firstName",
  "lastName",
  "email",
  "phone",
];

/**
 * Reads the optional "save answer to" setting. Unknown/malformed values are
 * ignored: the answer is still stored in the run variable.
 */
function contactSaveTarget(
  config: AskStepConfig,
): ContactSaveTarget | null {
  const raw = config.saveTo;
  if (!raw || typeof raw !== "object") return null;

  if (raw.type === "contact_field") {
    const field = CONTACT_FIELDS.find((candidate) => candidate === raw.field);
    return field ? { type: "contact_field", field } : null;
  }

  if (raw.type === "attribute") {
    const attributeId =
      typeof raw.attributeId === "string" ? raw.attributeId.trim() : "";
    return attributeId ? { type: "attribute", attributeId } : null;
  }

  return null;
}

export type WorkflowTurnInput = {
  botId: string;
  contactId: string;
  channel: string;
  message: string;
  /** True for the first message of a conversation (triggers start workflows). */
  isFirstMessage: boolean;
  /** Recent conversation, used by intent routing and the escape check. */
  history?: WorkflowHistoryEntry[];
  /** Bot instructions, so the router answers exactly like the chat does. */
  systemInstruction?: string;
};

/**
 * Runs the workflow for this visitor message.
 *
 * Returns `null` when no workflow is involved, in which case the caller should
 * fall back to the regular AI answer. All state lives in the store, so a run
 * survives restarts between messages.
 */
export async function handleWorkflowTurn(
  store: WorkflowStore,
  input: WorkflowTurnInput,
): Promise<EngineResult | null> {
  const active = await store.findActiveRun(input.contactId);

  if (active) {
    const workflow = await store.findWorkflow(active.workflowId);
    if (!workflow) {
      await store.updateRun(active.id, {
        status: "failed",
        currentStepKey: null,
        endReason: "workflow_missing",
        completedAt: new Date(),
        lastActivityAt: new Date(),
      });
      return null;
    }
    return execute(store, workflow, active, input.message, 0);
  }

  if (!input.isFirstMessage) return null;

  const workflow = await store.findTriggerWorkflow(
    input.botId,
    "conversation_start",
  );
  if (!workflow) return null;

  const run = await store.createRun({
    workflow,
    botId: input.botId,
    contactId: input.contactId,
    channel: input.channel,
  });

  return execute(store, workflow, run, null, 0);
}

// ---------------------------------------------------------------------------
// Phase 3: AI routing
// ---------------------------------------------------------------------------

type RoutingSource = {
  botId: string;
  contactId: string;
  channel: string;
};

type RoutingReason = {
  trigger: "keyword" | "intent" | "button";
  keyword?: string;
  reason?: string;
  fields: Record<string, string>;
  /** Model/usage of the AI routing call (absent for keyword triggers). */
  provider?: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
};

/** Spoken by the bot when a run is stopped but the AI router cannot reply. */
const CANCEL_ACK =
  "No problem — I've stopped that. What would you like to do instead?";

/**
 * Entry point for a live visitor message.
 *
 * Order of precedence:
 *   1. an active run collects pending required fields, then runs the workflow
 *      (the visitor can still stop it with "cancel" / a clear topic change);
 *   2. the first message of a conversation starts the conversation_start flow;
 *   3. keyword triggers match without any AI call;
 *   4. the AI router picks an intent workflow or answers normally.
 */
export async function routeWorkflowTurn(
  store: WorkflowStore,
  input: WorkflowTurnInput,
  deps: WorkflowTurnDeps = {},
): Promise<WorkflowTurnOutcome> {
  const active = await store.findActiveRun(input.contactId);
  let cancelled = false;

  if (active) {
    const collecting = active.pendingFields.length > 0;
    const escape = await escapeReason(store, active, input, deps, collecting);

    if (!escape) {
      if (collecting) {
        return collectPendingField(store, active, input);
      }

      const result = await handleWorkflowTurn(store, input);
      return result ? { type: "workflow", result } : { type: "none" };
    }

    await cancelRun(store, active, escape);
    cancelled = true;
    // The visitor moved on: route this same message again below.
  }

  if (!cancelled && input.isFirstMessage) {
    const result = await handleWorkflowTurn(store, input);
    if (result) return { type: "workflow", result };
  }

  const outcome = await routeMessage(store, input, deps);

  // The run is already stopped, so confirm that even if the AI quota is gone.
  if (cancelled && outcome.type === "unavailable") {
    return {
      type: "answer",
      answer: { text: CANCEL_ACK, tokensIn: 0, tokensOut: 0 },
    };
  }

  return outcome;
}

/**
 * Why (if at all) an active run should be abandoned.
 *
 * Explicit "stop/cancel" is handled locally. Otherwise the bot's AI is asked
 * only when the message is not a valid answer to the current question, which
 * keeps the check rare and cheap.
 */
async function escapeReason(
  store: WorkflowStore,
  run: RunSnapshot,
  input: WorkflowTurnInput,
  deps: WorkflowTurnDeps,
  collecting: boolean,
): Promise<string | null> {
  const explicit = explicitCancelReason(input.message);
  if (explicit) return explicit;

  if (!input.message.trim()) return null;

  if (collecting) {
    const field = run.pendingFields[0];
    const validation = validateAnswer(
      input.message,
      requiredFieldAsAskConfig(field),
    );
    if (validation.ok) return null;

    const workflow = await store.findWorkflow(run.workflowId);
    return askTopicChange(deps, {
      workflowName: workflow?.name ?? "workflow",
      question: fieldPrompt(field),
      input,
    });
  }

  const workflow = await store.findWorkflow(run.workflowId);
  if (!workflow) return null;

  const steps = await store.getSteps(workflow.id);
  const step = steps.find((entry) => entry.key === run.currentStepKey);
  if (!step || step.type !== "ask") return null;

  const config = step.config as unknown as AskStepConfig;
  if (validateAnswer(input.message, config).ok) return null;

  return askTopicChange(deps, {
    workflowName: workflow.name,
    question: interpolate(config.prompt ?? "", run.variables),
    input,
  });
}

async function askTopicChange(
  deps: WorkflowTurnDeps,
  {
    workflowName,
    question,
    input,
  }: {
    workflowName: string;
    question: string;
    input: WorkflowTurnInput;
  },
): Promise<string | null> {
  if (!deps.checkTopicChange) return null;

  try {
    const decision = await deps.checkTopicChange({
      workflowName,
      question,
      message: input.message,
      history: input.history ?? [],
    });
    if (!decision?.cancel) return null;
    return decision.reason?.trim() || "topic_change";
  } catch {
    // A routing hiccup must never break the conversation.
    return null;
  }
}

/** Keyword triggers first; then the AI router; otherwise the normal answer. */
async function routeMessage(
  store: WorkflowStore,
  input: WorkflowTurnInput,
  deps: WorkflowTurnDeps,
): Promise<WorkflowTurnOutcome> {
  const workflows = await store.listRoutableWorkflows(input.botId);

  const keyword = findKeywordWorkflow(workflows, input.message);
  if (keyword) {
    const fields = extractRequiredFields(
      keyword.workflow.requiredFields,
      input.message,
    );
    const result = await startRoutedWorkflow(store, keyword.workflow, input, {
      trigger: "keyword",
      keyword: keyword.keyword,
      fields,
    });
    return { type: "workflow", result };
  }

  const intentWorkflows = workflows.filter(
    (workflow) => workflow.triggerType === "intent",
  );
  if (intentWorkflows.length === 0 || !deps.resolveIntent) {
    return { type: "none" };
  }

  let decision = null;
  try {
    decision = await deps.resolveIntent({
      botId: input.botId,
      contactId: input.contactId,
      message: input.message,
      history: input.history ?? [],
      systemInstruction: input.systemInstruction ?? "",
      workflows: intentWorkflows,
    });
  } catch (error) {
    // Quota/rate limits will fail the fallback prompt too; tell the caller
    // instead of showing the visitor a generic model answer error.
    if (aiErrorStatus(error) === 429) {
      return { type: "unavailable", reason: "quota" };
    }
    // Any other failure falls back to the normal knowledge-base answer.
    return { type: "none" };
  }

  if (!decision) return { type: "none" };

  if (decision.kind === "answer") {
    const text = decision.text.trim();
    if (!text) return { type: "none" };

    const answer: EngineAnswer = {
      text,
      parts: decision.parts,
      tokensIn: decision.tokensIn ?? 0,
      tokensOut: decision.tokensOut ?? 0,
      provider: decision.provider,
      model: decision.model,
    };
    return { type: "answer", answer };
  }

  // Never trust an id the model invented, and never route to a workflow of
  // another bot or one that is disabled: `listRoutableWorkflows` already
  // filtered those, so only an exact id in this list can start.
  const workflow = intentWorkflows.find(
    (entry) => entry.id === decision.workflowId,
  );
  if (!workflow) return { type: "none" };

  const fields = sanitizeRequiredValues(
    workflow.requiredFields,
    decision.fields,
  );
  const result = await startRoutedWorkflow(store, workflow, input, {
    trigger: "intent",
    reason: decision.reason,
    fields,
    provider: decision.provider,
    model: decision.model,
    tokensIn: decision.tokensIn,
    tokensOut: decision.tokensOut,
  });
  return { type: "workflow", result };
}

/**
 * Creates the run, records why it was chosen, then either asks for the first
 * missing required field or executes the workflow immediately.
 */
async function startRoutedWorkflow(
  store: WorkflowStore,
  workflow: WorkflowSnapshot,
  source: RoutingSource,
  routing: RoutingReason,
): Promise<EngineResult> {
  const missing = missingRequiredFields(workflow.requiredFields, routing.fields);

  const run = await store.createRun({
    workflow,
    botId: source.botId,
    contactId: source.contactId,
    channel: source.channel,
    variables: routing.fields,
    pendingFields: missing,
  });

  // Phase 5 reads this to answer "why did this workflow run?".
  await store.log({
    runId: run.id,
    stepKey: "routing",
    stepType: null,
    output: {
      trigger: routing.trigger,
      workflow: workflow.name,
      ...(routing.keyword ? { keyword: routing.keyword } : {}),
      ...(routing.reason ? { reason: routing.reason } : {}),
      extracted: routing.fields,
      missing: missing.map((field) => field.name),
      ...(routing.provider ? { provider: routing.provider } : {}),
      ...(routing.model ? { model: routing.model } : {}),
      ...(routing.tokensIn !== undefined
        ? { tokensIn: routing.tokensIn }
        : {}),
      ...(routing.tokensOut !== undefined
        ? { tokensOut: routing.tokensOut }
        : {}),
    },
  });

  if (missing.length > 0) {
    return askForPendingField(store, run, workflow, missing);
  }

  return execute(store, workflow, run, null, 0);
}

/** Asks for the first pending required field and waits. */
async function askForPendingField(
  store: WorkflowStore,
  run: RunSnapshot,
  workflow: WorkflowSnapshot,
  pending: RequiredField[],
): Promise<EngineResult> {
  const prompt = interpolate(fieldPrompt(pending[0]), run.variables);

  await store.updateRun(run.id, {
    status: "waiting",
    currentStepKey: null,
    variables: run.variables,
    pendingFields: pending,
    lastActivityAt: new Date(),
  });

  return {
    runId: run.id,
    workflowId: workflow.id,
    workflowName: workflow.name,
    status: "waiting",
    messages: [
      {
        stepKey: "required_fields",
        kind: "ask",
        text: prompt,
        blocks: textBlocks(prompt),
      },
    ],
  };
}

/** Validates the visitor's answer for the first pending required field. */
async function collectPendingField(
  store: WorkflowStore,
  run: RunSnapshot,
  input: WorkflowTurnInput,
): Promise<WorkflowTurnOutcome> {
  const workflow = await store.findWorkflow(run.workflowId);
  if (!workflow) {
    await store.updateRun(run.id, {
      status: "failed",
      currentStepKey: null,
      pendingFields: [],
      endReason: "workflow_missing",
      completedAt: new Date(),
      lastActivityAt: new Date(),
    });
    return { type: "none" };
  }

  const pending = [...run.pendingFields];
  const field = pending[0];
  const config = requiredFieldAsAskConfig(field);
  const validation = validateAnswer(input.message, config);

  if (!validation.ok) {
    const errorText = config.errorMessage?.trim()
      ? interpolate(config.errorMessage, run.variables)
      : validation.error;
    const retry = config.retryPrompt?.trim()
      ? interpolate(config.retryPrompt, run.variables)
      : "";
    const text = retry ? `${errorText}\n\n${retry}` : errorText;

    await store.log({
      runId: run.id,
      stepKey: "required_fields",
      stepType: null,
      input: { message: input.message, field: field.name },
      error: validation.error,
    });

    await store.updateRun(run.id, {
      status: "waiting",
      currentStepKey: null,
      variables: run.variables,
      pendingFields: pending,
      lastActivityAt: new Date(),
    });

    return {
      type: "workflow",
      result: {
        runId: run.id,
        workflowId: workflow.id,
        workflowName: workflow.name,
        status: "waiting",
        messages: [
          {
            stepKey: "required_fields",
            kind: "error",
            text,
            blocks: textBlocks(text),
          },
        ],
      },
    };
  }

  const variables = { ...run.variables, [field.name]: validation.value };
  let contactUpdated = false;

  const saveTo =
    field.saveTo && field.saveTo.type !== "variable" ? field.saveTo : null;
  if (saveTo) {
    try {
      if (
        await store.saveContactAnswer(
          run.contactId,
          saveTo as ContactSaveTarget,
          validation.value,
        )
      ) {
        contactUpdated = true;
      }
    } catch (error) {
      await store.log({
        runId: run.id,
        stepKey: "required_fields",
        stepType: null,
        input: { field: field.name, saveTo },
        error:
          error instanceof Error
            ? `Could not save the required field: ${error.message}`
            : "Could not save the required field.",
      });
    }
  }

  await store.log({
    runId: run.id,
    stepKey: "required_fields",
    stepType: null,
    input: { message: input.message, field: field.name },
    output: { value: validation.value, saveTo: saveTo ?? null },
  });

  const rest = pending.slice(1);

  if (rest.length > 0) {
    const result = await askForPendingField(
      store,
      { ...run, variables, pendingFields: rest },
      workflow,
      rest,
    );
    return {
      type: "workflow",
      result: contactUpdated ? { ...result, contactUpdated: true } : result,
    };
  }

  // Every value is present: run the workflow body with them.
  await store.updateRun(run.id, {
    status: "running",
    currentStepKey: null,
    variables,
    pendingFields: [],
    lastActivityAt: new Date(),
  });

  const result = await execute(
    store,
    workflow,
    { ...run, variables, pendingFields: [], status: "running", currentStepKey: null },
    null,
    0,
  );

  return {
    type: "workflow",
    result: contactUpdated ? { ...result, contactUpdated: true } : result,
  };
}

async function cancelRun(
  store: WorkflowStore,
  run: RunSnapshot,
  reason: string,
): Promise<void> {
  await store.updateRun(run.id, {
    status: "cancelled",
    currentStepKey: null,
    pendingFields: [],
    endReason: reason,
    completedAt: new Date(),
    lastActivityAt: new Date(),
  });

  await store.log({
    runId: run.id,
    stepKey: "routing",
    stepType: null,
    output: { trigger: "escape", cancelled: true, reason },
  });
}

export type StartWorkflowInput = {
  botId: string;
  contactId: string;
  channel: string;
  workflowId: string;
};

/**
 * Starts a specific workflow (used by "go to workflow" buttons).
 * Any run already in progress for this contact is cancelled first, so a
 * visitor can never end up with two competing runs.
 */
export async function startWorkflow(
  store: WorkflowStore,
  input: StartWorkflowInput,
): Promise<EngineResult | null> {
  const workflow = await store.findWorkflow(input.workflowId);
  if (
    !workflow ||
    workflow.botId !== input.botId ||
    !workflow.active
  ) {
    return null;
  }

  // An empty flow would start a run that immediately ends: treat it as
  // unavailable rather than sending an empty reply.
  if ((await store.getSteps(workflow.id)).length === 0) return null;

  const active = await store.findActiveRun(input.contactId);
  if (active) {
    await store.updateRun(active.id, {
      status: "cancelled",
      currentStepKey: null,
      pendingFields: [],
      endReason: "replaced",
      completedAt: new Date(),
      lastActivityAt: new Date(),
    });
  }

  // Button clicks are explicit: ask for anything the workflow needs.
  return startRoutedWorkflow(store, workflow, input, {
    trigger: "button",
    reason: "button_click",
    fields: {},
  });
}

function configOf<T>(step: WorkflowStepSnapshot): T {
  return step.config as unknown as T;
}

function textBlocks(text: string): WorkflowBlock[] {
  return [{ type: "text", text }];
}

function result(
  run: RunSnapshot,
  workflow: WorkflowSnapshot,
  status: WorkflowRunStatus,
  messages: OutboundMessage[],
  contactUpdated: boolean,
): EngineResult {
  return {
    runId: run.id,
    workflowId: workflow.id,
    workflowName: workflow.name,
    status,
    messages,
    ...(contactUpdated ? { contactUpdated: true } : {}),
  };
}

async function execute(
  store: WorkflowStore,
  workflow: WorkflowSnapshot,
  run: RunSnapshot,
  input: string | null,
  gotoDepth: number,
): Promise<EngineResult> {
  const steps = await store.getSteps(workflow.id);
  const byKey = new Map(steps.map((step) => [step.key, step]));

  const variables: Record<string, unknown> = { ...run.variables };
  const messages: OutboundMessage[] = [];
  let contactUpdated = false;

  let currentKey: string | null =
    run.currentStepKey ?? steps[0]?.key ?? null;
  let pendingInput = input;

  async function finish(
    status: WorkflowRunStatus,
    endReason: string,
  ): Promise<EngineResult> {
    await store.updateRun(run.id, {
      status,
      currentStepKey: null,
      variables,
      endReason,
      completedAt:
        status === "completed" || status === "failed" || status === "cancelled"
          ? new Date()
          : null,
      lastActivityAt: new Date(),
    });
    return result(run, workflow, status, messages, contactUpdated);
  }

  async function waitFor(step: WorkflowStepSnapshot): Promise<EngineResult> {
    await store.updateRun(run.id, {
      status: "waiting",
      currentStepKey: step.key,
      variables,
      lastActivityAt: new Date(),
    });
    return result(run, workflow, "waiting", messages, contactUpdated);
  }

  for (let guard = 0; guard < MAX_STEPS_PER_TURN; guard += 1) {
    if (!currentKey) {
      return finish("completed", "finished");
    }

    const step = byKey.get(currentKey);
    if (!step) {
      // The flow was saved while this visitor was inside it and their current
      // step no longer exists. End the run instead of failing mid-conversation;
      // the next message is handled normally (AI / another flow).
      await store.log({
        runId: run.id,
        stepKey: currentKey,
        error: `Step "${currentKey}" was removed from the saved flow.`,
      });
      return finish("cancelled", "step_removed");
    }

    if (step.type === "ask") {
      const config = configOf<AskStepConfig>(step);
      const field = config.field?.trim();
      const prompt = interpolate(config.prompt ?? "", variables);

      if (!field || !prompt) {
        await store.log({
          runId: run.id,
          stepKey: step.key,
          stepType: "ask",
          error: "Ask step is missing a field or prompt.",
        });
        return finish("failed", "invalid_step");
      }

      if (pendingInput !== null) {
        const answer = pendingInput;
        pendingInput = null;

        const validation = validateAnswer(answer, config);
        if (!validation.ok) {
          await store.log({
            runId: run.id,
            stepKey: step.key,
            stepType: "ask",
            input: { message: answer },
            error: validation.error,
          });

          const errorText = config.errorMessage?.trim()
            ? interpolate(config.errorMessage, variables)
            : validation.error;
          // A short re-ask only; repeating the whole prompt is noisy and
          // confusing when the visitor already knows the question.
          const retry = config.retryPrompt?.trim()
            ? interpolate(config.retryPrompt, variables)
            : "";
          const text = retry ? `${errorText}\n\n${retry}` : errorText;

          messages.push({
            stepKey: step.key,
            kind: "error",
            text,
            blocks: textBlocks(text),
          });

          return waitFor(step);
        }

        variables[field] = validation.value;

        const saveTo = contactSaveTarget(config);
        if (saveTo) {
          try {
            if (
              await store.saveContactAnswer(
                run.contactId,
                saveTo,
                validation.value,
              )
            ) {
              contactUpdated = true;
            }
          } catch (error) {
            await store.log({
              runId: run.id,
              stepKey: step.key,
              stepType: "ask",
              input: { saveTo },
              error:
                error instanceof Error
                  ? `Could not save the answer to the contact: ${error.message}`
                  : "Could not save the answer to the contact.",
            });
          }
        }

        await store.log({
          runId: run.id,
          stepKey: step.key,
          stepType: "ask",
          input: { message: answer },
          output: { field, value: validation.value, saveTo: saveTo ?? null },
        });

        currentKey = step.nextKey ?? null;
        continue;
      }

      messages.push({
        stepKey: step.key,
        kind: "ask",
        text: prompt,
        blocks: textBlocks(prompt),
      });
      await store.log({
        runId: run.id,
        stepKey: step.key,
        stepType: "ask",
        output: { field, prompt },
      });

      return waitFor(step);
    }

    if (step.type === "message") {
      const config = configOf<MessageStepConfig>(step);
      const blocks = interpolateBlocks(config.blocks, variables);
      const text = interpolate(
        config.text?.trim() || textFromBlocks(config.blocks),
        variables,
      );

      if (text || blocks.length > 0) {
        messages.push({
          stepKey: step.key,
          kind: "message",
          text,
          blocks: blocks.length > 0 ? blocks : textBlocks(text),
        });
      }

      await store.log({
        runId: run.id,
        stepKey: step.key,
        stepType: "message",
        output: { text },
      });

      currentKey = step.nextKey ?? null;
      continue;
    }

    if (step.type === "condition") {
      const { rules, otherwise } = stepBranches(step);
      const matched = firstMatchingRule(rules, variables);
      const next = matched?.next ?? otherwise;

      await store.log({
        runId: run.id,
        stepKey: step.key,
        stepType: "condition",
        input: { variables },
        output: { matched, next },
      });

      currentKey = next;
      continue;
    }

    if (step.type === "goto") {
      const config = configOf<GotoStepConfig>(step);

      if (gotoDepth >= MAX_GOTO_DEPTH) {
        await store.log({
          runId: run.id,
          stepKey: step.key,
          stepType: "goto",
          error: "Too many workflow hops in one turn.",
        });
        return finish("failed", "goto_limit");
      }

      const target = config.workflowId
        ? await store.findWorkflow(config.workflowId)
        : null;

      if (!target) {
        await store.log({
          runId: run.id,
          stepKey: step.key,
          stepType: "goto",
          output: { to: config.workflowId ?? null },
          error: "Target workflow is missing.",
        });
        return finish("failed", "goto_missing");
      }

      await store.log({
        runId: run.id,
        stepKey: step.key,
        stepType: "goto",
        output: { to: target.id },
      });

      await store.updateRun(run.id, {
        status: "completed",
        currentStepKey: null,
        variables,
        endReason: "goto",
        completedAt: new Date(),
        lastActivityAt: new Date(),
      });

      const nextRun = await store.createRun({
        workflow: target,
        botId: run.botId,
        contactId: run.contactId,
        channel: run.channel,
      });

      const next = await execute(store, target, nextRun, null, gotoDepth + 1);
      return {
        ...next,
        messages: [...messages, ...next.messages],
        ...(next.contactUpdated || contactUpdated
          ? { contactUpdated: true }
          : {}),
      };
    }

    // step.type === "end"
    const config = configOf<EndStepConfig>(step);
    const blocks = interpolateBlocks(config.blocks, variables);
    const text = interpolate(
      config.text?.trim() || textFromBlocks(config.blocks),
      variables,
    );

    if (text || blocks.length > 0) {
      messages.push({
        stepKey: step.key,
        kind: "end",
        text,
        blocks: blocks.length > 0 ? blocks : textBlocks(text),
      });
    }

    await store.log({
      runId: run.id,
      stepKey: step.key,
      stepType: "end",
      output: { reason: config.reason?.trim() || "end" },
    });

    return finish("completed", config.reason?.trim() || "end");
  }

  await store.log({
    runId: run.id,
    error: `Step limit (${MAX_STEPS_PER_TURN}) exceeded.`,
  });
  return finish("failed", "step_limit");
}
