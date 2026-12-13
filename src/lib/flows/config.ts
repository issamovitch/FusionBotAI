/**
 * Flows configuration values.
 *
 * Keep limits in one place so the builder, the API and the runtime agree.
 */

const DEFAULT_MAX_TRIGGERS = 30;
const DEFAULT_MAX_UPLOAD_MB = 10;

function readPositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Maximum AI triggers one bot can expose to the model as tools. A flow with a
 * None or Conversation-start trigger does not use one of these slots.
 */
export function maxTriggersPerBot(
  env: Record<string, string | undefined> = process.env,
): number {
  return Math.min(
    readPositiveInt(env.FLOWS_MAX_TRIGGERS_PER_BOT, DEFAULT_MAX_TRIGGERS),
    1_000,
  );
}

/** Maximum size of a file uploaded through a media node. */
export function maxUploadBytes(
  env: Record<string, string | undefined> = process.env,
): number {
  const megabytes = Math.min(
    readPositiveInt(env.FLOWS_UPLOAD_MAX_MB, DEFAULT_MAX_UPLOAD_MB),
    200,
  );
  return megabytes * 1024 * 1024;
}
