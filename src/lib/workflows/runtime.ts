import type { AiService } from "@/lib/ai/service";
import { routeWorkflowTurn, startWorkflow } from "@/lib/workflows/engine";
import type {
  StartWorkflowInput,
  WorkflowTurnInput,
} from "@/lib/workflows/engine";
import { prismaWorkflowStore } from "@/lib/workflows/store";
import type { WorkflowTurnOutcome } from "@/lib/workflows/types";

/**
 * Production entry point: workflow engine backed by the database and the
 * bot's intent router.
 *
 * Keyword triggers never reach the AI; intent routing reads the conversation
 * and either answers directly or picks one of the bot's published workflows.
 * `ai` is the per-bot service (provider/model/key), so routing and escape
 * checks use the same settings as normal chat answers.
 */
export async function runWorkflowTurn(
  input: WorkflowTurnInput,
  ai: AiService,
  options: { allowAi?: boolean } = {},
): Promise<WorkflowTurnOutcome> {
  const allowAi = options.allowAi ?? true;

  return routeWorkflowTurn(prismaWorkflowStore, input,
    allowAi
      ? {
          resolveIntent: (resolution) =>
            ai.routeIntent({
              systemInstruction: resolution.systemInstruction,
              history: resolution.history,
              message: resolution.message,
              workflows: resolution.workflows,
            }),
          checkTopicChange: (resolution) => ai.checkTopicChange(resolution),
        }
      : {},
  );
}

/** Starts a published workflow directly (button actions, phase 2+). */
export async function startWorkflowRun(
  input: StartWorkflowInput,
): Promise<Awaited<ReturnType<typeof startWorkflow>>> {
  return startWorkflow(prismaWorkflowStore, input);
}
