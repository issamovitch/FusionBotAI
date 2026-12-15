import "server-only";

import { fetchPublic } from "@/lib/crawl/ssrf";
import type { ApiRequestNodeConfig } from "@/lib/flows/logic-config";
import { isHttpUrl } from "@/lib/flows/media";
import { interpolateVariables } from "@/lib/flows/variables";

export const MAX_API_RESPONSE_BYTES = 512 * 1024;

export class ApiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export type ApiRequestResult = {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string | null;
  text: string;
  json: unknown;
  durationMs: number;
  url: string;
};

export async function readLimitedText(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < MAX_API_RESPONSE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      parts.push(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(Math.min(size, MAX_API_RESPONSE_BYTES));
  let offset = 0;
  for (const part of parts) {
    const take = Math.min(part.byteLength, merged.length - offset);
    merged.set(part.subarray(0, take), offset);
    offset += take;
    if (offset >= merged.length) break;
  }
  return new TextDecoder("utf-8").decode(merged);
}

/**
 * Sends one API Request node exactly as the runtime will, with the supplied
 * variable values (real at runtime, samples in the builder test).
 */
export async function executeApiRequest(
  config: ApiRequestNodeConfig,
  values: Record<string, string>,
): Promise<ApiRequestResult> {
  const url = interpolateVariables(config.url, values).trim();
  if (!isHttpUrl(url)) {
    throw new ApiRequestError("The API URL must start with http:// or https://.");
  }

  const headers = new Headers();
  for (const header of config.headers) {
    const key = header.key.trim();
    if (!key) continue;
    headers.set(key, interpolateVariables(header.value, values));
  }

  let body: string | undefined;
  if (config.bodyType === "json") {
    body = interpolateVariables(config.body, values);
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
  } else if (config.bodyType === "text") {
    body = interpolateVariables(config.body, values);
    if (!headers.has("content-type")) {
      headers.set("content-type", "text/plain; charset=utf-8");
    }
  }

  const started = Date.now();
  const response = await fetchPublic(
    url,
    {
      method: config.method,
      headers,
      ...(body !== undefined && config.method !== "GET" ? { body } : {}),
    },
    {
      timeoutMs: config.timeoutSeconds * 1_000,
      maxRedirects: 3,
      accept: "*/*",
    },
  );
  const text = await readLimitedText(response);

  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    contentType: response.headers.get("content-type"),
    text,
    json,
    durationMs: Date.now() - started,
    url,
  };
}
