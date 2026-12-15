"use client";

import type { MediaNodeType } from "@/lib/flows/media";

export type UploadedFile = {
  url: string;
  name: string;
  size: number;
  mime: string;
};

async function readError(response: Response): Promise<string> {
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  return data.error || "The upload failed. Please try again.";
}

/** Sends one file to the bot's uploads endpoint. */
export async function uploadFlowFile(
  botId: string,
  file: File,
  kind: MediaNodeType,
): Promise<UploadedFile> {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", file);

  const response = await fetch(`/api/chatbots/${botId}/uploads`, {
    method: "POST",
    body: form,
  });
  const data = (await response.json().catch(() => ({}))) as {
    upload?: UploadedFile;
    error?: string;
  };
  if (!response.ok || !data.upload) {
    throw new Error(data.error || (await readError(response)));
  }
  return data.upload;
}

const limitCache = new Map<string, Promise<number>>();

/** Configured upload cap in MB (10 when the request fails). */
export function uploadLimitMb(botId: string): Promise<number> {
  const cached = limitCache.get(botId);
  if (cached) return cached;

  const request = fetch(`/api/chatbots/${botId}/uploads`, {
    cache: "no-store",
  })
    .then(async (response) => {
      const data = (await response.json().catch(() => ({}))) as {
        maxMb?: number;
      };
      return response.ok && typeof data.maxMb === "number" ? data.maxMb : 10;
    })
    .catch(() => 10);

  limitCache.set(botId, request);
  return request;
}
