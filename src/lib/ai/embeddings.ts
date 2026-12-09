/**
 * Embeddings through any OpenAI-compatible `/embeddings` endpoint.
 *
 * The provider is chosen by env (LLM_BASE_URL, LLM_API_KEY, EMBED_MODEL), and
 * EMBED_DIM is sent as the requested vector size so switching providers does
 * not change the Chunk table. The API key is never logged.
 */

/** Must match the `vector(N)` column on Chunk (see prisma/schema.prisma). */
export const CHUNK_VECTOR_DIM = 1536;

export type EmbeddingConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  dim: number;
};

export function resolveEmbeddingConfig(
  env: NodeJS.ProcessEnv = process.env,
): EmbeddingConfig {
  const baseUrl = (env.LLM_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (env.LLM_API_KEY ?? "").trim();
  const model = (env.EMBED_MODEL ?? "").trim();
  const dim = Number(env.EMBED_DIM || CHUNK_VECTOR_DIM);

  if (!baseUrl) throw new Error("LLM_BASE_URL is not set.");
  if (!apiKey) throw new Error("LLM_API_KEY is not set.");
  if (!model) throw new Error("EMBED_MODEL is not set.");
  if (!Number.isInteger(dim) || dim <= 0) {
    throw new Error("EMBED_DIM must be a positive integer.");
  }
  if (dim !== CHUNK_VECTOR_DIM) {
    throw new Error(
      `EMBED_DIM is ${dim} but the Chunk table stores vector(${CHUNK_VECTOR_DIM}). ` +
        `Use EMBED_DIM=${CHUNK_VECTOR_DIM}, or change the column first: ` +
        `ALTER TABLE "Chunk" ALTER COLUMN embedding TYPE vector(${dim});`,
    );
  }

  return { baseUrl, apiKey, model, dim };
}

type EmbeddingRow = { embedding?: unknown; index?: number };

function toVector(value: unknown, expectedDim: number): number[] {
  if (!Array.isArray(value) || value.length !== expectedDim) {
    const actual = Array.isArray(value) ? value.length : 0;
    throw new Error(
      `Embedding model returned ${actual} dimensions, expected ${expectedDim}. ` +
        `Check EMBED_MODEL and EMBED_DIM.`,
    );
  }
  return value.map((entry) => {
    const numeric = typeof entry === "number" ? entry : Number(entry);
    return Number.isFinite(numeric) ? numeric : 0;
  });
}

function snippet(value: string, max = 300): string {
  const oneLine = value.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

async function requestBatch(
  config: EmbeddingConfig,
  input: string[],
  timeoutMs: number,
): Promise<number[][]> {
  const response = await fetch(`${config.baseUrl}/embeddings`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      input,
      dimensions: config.dim,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const raw = await response.text();

  if (!response.ok) {
    const error = new Error(
      `Embedding request failed with HTTP ${response.status}: ${snippet(raw)}`,
    ) as Error & { retriable?: boolean };
    error.retriable = response.status === 429 || response.status >= 500;
    throw error;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error("Embedding API returned invalid JSON.");
  }

  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length !== input.length) {
    throw new Error(
      `Embedding API returned ${
        Array.isArray(data) ? data.length : 0
      } vectors for ${input.length} inputs.`,
    );
  }

  const rows = data as EmbeddingRow[];
  const ordered = rows.every((row) => typeof row.index === "number")
    ? [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    : rows;

  return ordered.map((row) => toVector(row.embedding, config.dim));
}

/** Embeds texts in small batches, retrying transient failures. */
export async function embedTexts(
  texts: string[],
  options: { batchSize?: number; timeoutMs?: number } = {},
): Promise<number[][]> {
  const config = resolveEmbeddingConfig();
  if (!texts.length) return [];

  const batchSize = Math.max(1, Math.min(options.batchSize ?? 16, 64));
  const timeoutMs = options.timeoutMs ?? 60_000;
  const vectors: number[][] = [];

  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);

    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        vectors.push(...(await requestBatch(config, batch, timeoutMs)));
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        const retriable =
          (error as { retriable?: boolean }).retriable === true ||
          error instanceof TypeError; // network-level failures
        if (!retriable || attempt === 3) break;
        await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
      }
    }

    if (lastError) throw lastError;
  }

  return vectors;
}

/** pgvector text literal: [0.1,0.2,...] */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
