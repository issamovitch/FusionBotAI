/**
 * Text chunking for embeddings.
 *
 * Targets ~800 tokens per chunk with ~100 tokens of overlap. Token counts are
 * estimated at 4 characters per token, which is close enough for English site
 * copy and avoids shipping a tokenizer into the crawl task.
 */

const AVG_CHARS_PER_TOKEN = 4;

export type ChunkOptions = {
  targetTokens?: number;
  overlapTokens?: number;
};

function toBlocks(text: string, targetChars: number): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const blocks: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= targetChars) {
      blocks.push(paragraph);
      continue;
    }

    // Long paragraph: split on sentence boundaries before resorting to a hard
    // cut inside chunkText().
    const sentences = paragraph.split(/(?<=[.!?])\s+(?=[A-Z0-9"'“(\[])/);
    if (sentences.length <= 1) {
      blocks.push(paragraph);
    } else {
      for (const sentence of sentences) {
        const value = sentence.trim();
        if (value) blocks.push(value);
      }
    }
  }
  return blocks;
}

/** Last `size` characters of `text`, trimmed to a word boundary. */
function overlapTail(text: string, size: number): string {
  if (size <= 0 || !text) return "";
  if (text.length <= size) return text;
  const tail = text.slice(-size);
  const firstSpace = tail.indexOf(" ");
  return firstSpace === -1 ? tail : tail.slice(firstSpace + 1);
}

function hardSplit(text: string, size: number, overlap: number): string[] {
  const step = Math.max(1, size - overlap);
  const pieces: string[] = [];
  for (let start = 0; start < text.length; start += step) {
    pieces.push(text.slice(start, start + size));
    if (start + size >= text.length) break;
  }
  return pieces;
}

export function chunkText(text: string, options: ChunkOptions = {}): string[] {
  const targetChars = Math.max(
    400,
    Math.round((options.targetTokens ?? 800) * AVG_CHARS_PER_TOKEN),
  );
  const overlapChars = Math.min(
    Math.round((options.overlapTokens ?? 100) * AVG_CHARS_PER_TOKEN),
    Math.floor(targetChars / 2),
  );

  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized) return [];

  const blocks = toBlocks(normalized, targetChars);
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;

  const flush = () => {
    const joined = current.join("\n\n").trim();
    if (joined) chunks.push(joined);
    current = [];
    currentLength = 0;
  };

  for (const block of blocks) {
    if (block.length > targetChars) {
      flush();
      const pieces = hardSplit(block, targetChars, overlapChars);
      for (const piece of pieces.slice(0, -1)) {
        const value = piece.trim();
        if (value) chunks.push(value);
      }
      const last = pieces[pieces.length - 1]?.trim() ?? "";
      if (last) {
        current = [last];
        currentLength = last.length;
      }
      continue;
    }

    if (currentLength > 0 && currentLength + 2 + block.length > targetChars) {
      const previous = current.join("\n\n");
      flush();
      const carry = overlapTail(previous, overlapChars).trim();
      if (carry) {
        current = [carry];
        currentLength = carry.length;
      }
    }

    current.push(block);
    currentLength += (currentLength > 0 ? 2 : 0) + block.length;
  }
  flush();

  return chunks;
}

export type TextChunk = { content: string; sourceUrl: string };

/**
 * Chunks a crawled page and prefixes every chunk with the page title so a
 * retrieved chunk still says which page (and therefore which topic) it is from.
 */
export function chunksForPage(
  page: { url: string; title: string; text: string },
  options: ChunkOptions = {},
): TextChunk[] {
  return chunkText(page.text, options).map((chunk) => ({
    content: page.title ? `${page.title}\n\n${chunk}` : chunk,
    sourceUrl: page.url,
  }));
}
