import "server-only";

import {
  KB_CHUNK_OVERLAP_TOKENS,
  KB_CHUNK_TARGET_TOKENS,
} from "@/lib/knowledge/config";

/**
 * Knowledge Base chunking for embeddings.
 *
 * Targets ~350 tokens per chunk with ~50 tokens of overlap (4 chars per token).
 * Chunks are assembled only from whole paragraphs and whole sentences, so the
 * split never lands mid-word or mid-sentence. Long sections repeat their
 * heading on every chunk to keep the heading with the text under it.
 */

const CHARS_PER_TOKEN = 4;
const TARGET_CHARS = KB_CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN;
const OVERLAP_CHARS = KB_CHUNK_OVERLAP_TOKENS * CHARS_PER_TOKEN;

type Unit = {
  text: string;
  /** Separator placed before this unit when it follows another unit. */
  separatorBefore: " " | "\n\n";
};

type Section = {
  heading: string | null;
  units: Unit[];
};

const SENTENCE_END = new Set([
  ".",
  "!",
  "?",
  "…",
  "。",
  "！",
  "？",
  "।",
  "؟",
  "۔",
  "።",
]);
const CLOSERS = /["'”’»)\]】）]/;
const CJK_OR_UNSPACED_END = new Set(["。", "！", "？", "…", "।", "؟", "۔", "።"]);

function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isHeadingBlock(paragraph: string): boolean {
  const value = paragraph.trim();
  if (!value || value.includes("\n")) return false;
  if (/^#{1,6}\s+\S/.test(value)) return true;
  if (value.length > 100) return false;
  if (!/\p{L}/u.test(value)) return false;
  if (/[.!?;。！？；]$/.test(value)) return false;
  if (/^[-*•·]\s+/.test(value)) return false;
  return value.split(/\s+/).length <= 12;
}

function splitSentences(paragraph: string): string[] {
  const text = paragraph.trim();
  if (!text) return [];

  const sentences: string[] = [];
  let start = 0;
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    if (!SENTENCE_END.has(char)) {
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < text.length && SENTENCE_END.has(text[end])) end += 1;
    while (end < text.length && CLOSERS.test(text[end])) end += 1;

    const next = text[end];
    const unspaced = CJK_OR_UNSPACED_END.has(char);
    let boundary = false;

    if (unspaced) {
      boundary = true;
    } else if (text[end - 1] !== char && CLOSERS.test(text[end - 1])) {
      // Closing quote/bracket after punctuation: split when followed by
      // whitespace or end of text.
      boundary = next === undefined || /\s/.test(next) || CLOSERS.test(next);
    } else if (char === ".") {
      // Do not split decimals, domains, or other dotted tokens.
      boundary = next === undefined || /\s/.test(next);
    } else {
      boundary = next === undefined || /\s/.test(next);
    }

    if (!boundary) {
      index += 1;
      continue;
    }

    const sentence = text.slice(start, end).trim();
    if (sentence) sentences.push(sentence);
    start = end;
    while (start < text.length && /\s/.test(text[start])) start += 1;
    index = start;
  }

  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences.length > 0 ? sentences : [text];
}

function parseSections(text: string): Section[] {
  const normalized = normalizeText(text);
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const sections: Section[] = [];
  let current: Section = { heading: null, units: [] };

  const pushCurrent = () => {
    if (current.heading || current.units.length > 0) sections.push(current);
  };

  for (const paragraph of paragraphs) {
    if (isHeadingBlock(paragraph)) {
      const heading = paragraph.replace(/^#{1,6}\s+/, "").trim();
      if (!heading) continue;
      if (current.units.length === 0) {
        current.heading = current.heading
          ? `${current.heading}\n${heading}`
          : heading;
      } else {
        pushCurrent();
        current = { heading, units: [] };
      }
      continue;
    }

    const sentences = splitSentences(paragraph);
    sentences.forEach((sentence, sentenceIndex) => {
      current.units.push({
        text: sentence,
        separatorBefore: sentenceIndex === 0 ? "\n\n" : " ",
      });
    });
  }
  pushCurrent();
  return sections;
}

function joinUnits(units: Unit[]): string {
  let joined = "";
  units.forEach((unit, index) => {
    if (index === 0) {
      joined = unit.text;
      return;
    }
    joined +=
      (unit.separatorBefore === "\n\n" ? "\n\n" : " ") + unit.text;
  });
  return joined;
}

function trailingOverlap(units: Unit[]): Unit[] {
  let overlap: Unit[] = [];
  for (let start = units.length - 1; start >= 0; start -= 1) {
    const candidate = units.slice(start);
    if (joinUnits(candidate).length > OVERLAP_CHARS) break;
    overlap = candidate;
  }
  return overlap;
}

function chunkSection(section: Section): string[] {
  const heading = section.heading?.trim() ?? "";
  const headingPrefix = heading ? `${heading}\n\n` : "";
  if (section.units.length === 0) return heading ? [heading] : [];

  const chunks: string[] = [];
  const contentLimit = Math.max(1, TARGET_CHARS - headingPrefix.length);
  const emit = (units: Unit[]) => {
    const content = joinUnits(units).trim();
    if (content) chunks.push(`${headingPrefix}${content}`.trim());
  };

  let index = 0;
  let carry: Unit[] = [];

  while (index < section.units.length) {
    const chunkUnits: Unit[] = [...carry];
    let chunkLength = joinUnits(chunkUnits).length;
    let addedAny = false;

    while (index < section.units.length) {
      const next = section.units[index];
      const separator = chunkUnits.length === 0 ? "" : next.separatorBefore;
      const nextLength = chunkLength + separator.length + next.text.length;

      if (nextLength > contentLimit && chunkUnits.length > 0) {
        if (!addedAny) {
          // Only overlap is present and the next unit does not fit with it.
          chunkUnits.length = 0;
          chunkLength = 0;
          continue;
        }
        break;
      }

      chunkUnits.push(next);
      chunkLength = nextLength;
      index += 1;
      addedAny = true;
      if (chunkLength >= contentLimit) break;
    }

    if (chunkUnits.length === 0) break;

    emit(chunkUnits);
    carry = trailingOverlap(chunkUnits);
  }

  return chunks;
}

/** Splits extracted Knowledge Base text into overlapping sentence-aligned chunks. */
export function chunkKnowledgeText(text: string): string[] {
  const chunks: string[] = [];
  for (const section of parseSections(text)) {
    chunks.push(...chunkSection(section));
  }
  return chunks;
}
