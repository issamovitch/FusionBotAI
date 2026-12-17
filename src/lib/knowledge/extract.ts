import "server-only";

import { constants as zlibConstants, inflateRawSync, inflateSync } from "node:zlib";

import type { KnowledgeFileKind } from "@/lib/knowledge/config";

export class KnowledgeExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeExtractionError";
  }
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.slice(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const buffer = Buffer.from(bytes);
    let output = "";
    for (let index = 2; index + 1 < buffer.length; index += 2) {
      output += String.fromCharCode((buffer[index] << 8) | buffer[index + 1]);
    }
    return output;
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.slice(3));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch {
      return Buffer.from(bytes).toString("latin1");
    }
  }
}

function extractTxt(bytes: Uint8Array): string {
  return normalizeExtractedText(decodeTextBytes(bytes));
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    if (lower.startsWith("#x")) {
      const code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith("#")) {
      const code = parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

function readU16(bytes: Buffer, offset: number): number {
  if (offset + 2 > bytes.length) throw new KnowledgeExtractionError("This DOCX file could not be read.");
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Buffer, offset: number): number {
  if (offset + 4 > bytes.length) throw new KnowledgeExtractionError("This DOCX file could not be read.");
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readZipEntry(bytes: Buffer, targetName: string): Buffer | null {
  let eocd = -1;
  const minOffset = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= minOffset; offset -= 1) {
    if (readU32(bytes, offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd === -1) throw new KnowledgeExtractionError("This DOCX file could not be read.");

  const entryCount = readU16(bytes, eocd + 10);
  const directoryOffset = readU32(bytes, eocd + 16);
  let position = directoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (position + 46 > bytes.length || readU32(bytes, position) !== 0x02014b50) {
      break;
    }
    const method = readU16(bytes, position + 10);
    const compressedSize = readU32(bytes, position + 20);
    const nameLength = readU16(bytes, position + 28);
    const extraLength = readU16(bytes, position + 30);
    const commentLength = readU16(bytes, position + 32);
    const localOffset = readU32(bytes, position + 42);
    const nameEnd = position + 46 + nameLength;
    if (nameEnd > bytes.length) break;
    const name = bytes.subarray(position + 46, nameEnd).toString("utf8");

    if (name === targetName) {
      if (localOffset + 30 > bytes.length || readU32(bytes, localOffset) !== 0x04034b50) {
        throw new KnowledgeExtractionError("This DOCX file could not be read.");
      }
      const localNameLength = readU16(bytes, localOffset + 26);
      const localExtraLength = readU16(bytes, localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = Math.min(bytes.length, dataStart + compressedSize);
      if (dataStart > bytes.length || dataEnd < dataStart) {
        throw new KnowledgeExtractionError("This DOCX file could not be read.");
      }
      const compressed = bytes.subarray(dataStart, dataEnd);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) {
        try {
          return inflateRawSync(compressed);
        } catch {
          throw new KnowledgeExtractionError("This DOCX file could not be read.");
        }
      }
      throw new KnowledgeExtractionError(
        "This DOCX file uses an unsupported compression method.",
      );
    }

    position = nameEnd + extraLength + commentLength;
  }

  return null;
}

function extractDocx(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const documentXml = readZipEntry(buffer, "word/document.xml");
  if (!documentXml) {
    throw new KnowledgeExtractionError("This DOCX file could not be read.");
  }

  const xml = documentXml.toString("utf8");
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [xml];
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const withBreaks = paragraph
      .replace(/<w:tab\b[^>]*\/?>/g, "\t")
      .replace(/<w:br\b[^>]*\/?>/g, "\n");
    const parts: string[] = [];
    const textPattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let match: RegExpExecArray | null;
    while ((match = textPattern.exec(withBreaks))) {
      parts.push(decodeXmlEntities(match[1] ?? ""));
    }
    if (parts.length > 0) lines.push(parts.join(""));
  }

  return normalizeExtractedText(lines.join("\n"));
}

// ---------------------------------------------------------------------------
// PDF text extraction (built-in, no external service)
// ---------------------------------------------------------------------------

type PdfObject = {
  number: number;
  dict: string;
  decoded: string | null;
};

type PdfCMap = {
  map: Map<string, string>;
  lengths: number[];
};

type PdfOperand =
  | { type: "string"; bytes: number[] }
  | { type: "name"; value: string }
  | { type: "number"; value: number }
  | { type: "array"; items: Array<{ type: "string"; bytes: number[] } | { type: "number"; value: number }> };

function inflatePdfStream(data: Buffer): Buffer | null {
  try {
    return inflateSync(data);
  } catch {
    try {
      return inflateSync(data, {
        finishFlush: zlibConstants.Z_SYNC_FLUSH,
      });
    } catch {
      try {
        return inflateRawSync(data, {
          finishFlush: zlibConstants.Z_SYNC_FLUSH,
        });
      } catch {
        return null;
      }
    }
  }
}

function decodePdfStream(dict: string, raw: Buffer): Buffer | null {
  const filterMatch = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
  if (!filterMatch) return raw;
  const names = filterMatch[1].match(/\/[A-Za-z0-9]+/g)?.map((entry) => entry.slice(1)) ?? [];
  if (names.length === 0) return raw;
  if (names.length === 1 && names[0] === "FlateDecode") {
    return inflatePdfStream(raw);
  }
  if (names[0] === "ASCIIHexDecode" && names.length === 1) {
    const text = raw
      .toString("latin1")
      .replace(/\s+/g, "")
      .replace(/>.*$/, "");
    const padded = text.length % 2 === 0 ? text : `${text}0`;
    return Buffer.from(padded, "hex");
  }
  return null;
}

function parsePdfObjects(buffer: Buffer): Map<number, PdfObject> {
  const text = buffer.toString("latin1");
  const objects = new Map<number, PdfObject>();
  const headerPattern = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;

  while ((match = headerPattern.exec(text))) {
    const number = Number(match[1]);
    const bodyStart = headerPattern.lastIndex;
    const endObj = text.indexOf("endobj", bodyStart);
    const streamIndex = text.indexOf("stream", bodyStart);

    if (streamIndex !== -1 && (endObj === -1 || streamIndex < endObj)) {
      const dict = text.slice(bodyStart, streamIndex);
      let dataStart = streamIndex + "stream".length;
      if (text[dataStart] === "\r") dataStart += 1;
      if (text[dataStart] === "\n") dataStart += 1;
      const endStream = text.indexOf("endstream", dataStart);
      const dataEnd = endStream === -1 ? text.length : endStream;
      const raw = buffer.subarray(dataStart, dataEnd);
      let decoded: string | null = null;
      try {
        const inflated = decodePdfStream(dict, raw);
        if (inflated) decoded = inflated.toString("latin1");
      } catch {
        decoded = null;
      }
      if (!objects.has(number)) {
        objects.set(number, { number, dict, decoded });
      }
      const endObjAfter = endStream === -1 ? -1 : text.indexOf("endobj", endStream);
      headerPattern.lastIndex = endObjAfter === -1 ? text.length : endObjAfter + 6;
    } else {
      const dict = text.slice(bodyStart, endObj === -1 ? text.length : endObj);
      if (!objects.has(number)) {
        objects.set(number, { number, dict, decoded: null });
      }
      headerPattern.lastIndex = endObj === -1 ? text.length : endObj + 6;
    }
  }

  return objects;
}

function cleanHex(value: string): string {
  return value.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
}

function decodeUtf16BeHex(hex: string): string {
  const clean = cleanHex(hex);
  const padded = clean.length % 2 === 0 ? clean : `${clean}0`;
  const bytes = Buffer.from(padded, "hex");
  let output = "";
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    output += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
  }
  return output;
}

function incrementUtf16BeHex(hex: string, offset: number): string {
  const clean = cleanHex(hex);
  if (!clean) return clean;
  const bytes = Buffer.from(clean, "hex");
  if (bytes.length < 2) return clean;
  let units: number[] = [];
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    units.push((bytes[index] << 8) | bytes[index + 1]);
  }
  let carry = offset;
  for (let index = units.length - 1; index >= 0 && carry > 0; index -= 1) {
    const next = units[index] + carry;
    units[index] = next & 0xffff;
    carry = Math.floor(next / 0x10000);
  }
  units = units.slice(-Math.max(1, bytes.length / 2));
  return units.map((unit) => unit.toString(16).toUpperCase().padStart(4, "0")).join("");
}

function parsePdfCMap(text: string): PdfCMap {
  const map = new Map<string, string>();
  const lengths = new Set<number>();

  const addEntry = (source: string, destination: string) => {
    const sourceHex = cleanHex(source);
    if (!sourceHex) return;
    const key = sourceHex.padStart(Math.ceil(sourceHex.length / 2) * 2, "0");
    map.set(key, decodeUtf16BeHex(destination));
    lengths.add(Math.ceil(key.length / 2));
  };

  const bfcharBlocks = text.match(/beginbfchar[\s\S]*?endbfchar/g) ?? [];
  for (const block of bfcharBlocks) {
    const pairPattern = /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>/g;
    let pair: RegExpExecArray | null;
    while ((pair = pairPattern.exec(block))) {
      addEntry(pair[1], pair[2]);
    }
  }

  const bfrangeBlocks = text.match(/beginbfrange[\s\S]*?endbfrange/g) ?? [];
  for (const block of bfrangeBlocks) {
    const rangePattern =
      /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>\s*(?:<([0-9a-fA-F\s]+)>|\[([^\]]*)\])/g;
    let range: RegExpExecArray | null;
    while ((range = rangePattern.exec(block))) {
      const sourceStartHex = cleanHex(range[1]);
      const sourceEndHex = cleanHex(range[2]);
      if (!sourceStartHex || !sourceEndHex) continue;
      const sourceLength = Math.max(sourceStartHex.length, sourceEndHex.length);
      const start = parseInt(sourceStartHex.padStart(sourceLength, "0"), 16);
      const end = parseInt(sourceEndHex.padStart(sourceLength, "0"), 16);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 65_536) {
        continue;
      }
      const singleDestination = cleanHex(range[3] ?? "");
      const arrayDestinations = (range[4]?.match(/<([0-9a-fA-F\s]+)>/g) ?? []).map(
        (entry) => cleanHex(entry),
      );
      for (let code = start; code <= end; code += 1) {
        const sourceKey = code
          .toString(16)
          .toUpperCase()
          .padStart(sourceLength, "0");
        const destination =
          arrayDestinations.length > 0
            ? arrayDestinations[code - start]
            : singleDestination
              ? incrementUtf16BeHex(singleDestination, code - start)
              : "";
        if (!destination) continue;
        map.set(sourceKey, decodeUtf16BeHex(destination));
        lengths.add(Math.ceil(sourceKey.length / 2));
      }
    }
  }

  return {
    map,
    lengths: Array.from(lengths).sort((a, b) => b - a),
  };
}

function decodePdfTextBytes(bytes: number[], cmap: PdfCMap | null): string {
  if (bytes.length === 0) return "";
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let output = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      output += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    }
    return output;
  }

  if (cmap && cmap.map.size > 0 && cmap.lengths.length > 0) {
    let output = "";
    let index = 0;
    while (index < bytes.length) {
      let matched = false;
      for (const length of cmap.lengths) {
        if (index + length > bytes.length) continue;
        const key = Buffer.from(bytes.slice(index, index + length))
          .toString("hex")
          .toUpperCase();
        const replacement = cmap.map.get(key);
        if (replacement !== undefined) {
          output += replacement;
          index += length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        output += String.fromCharCode(bytes[index]);
        index += 1;
      }
    }
    return output;
  }

  try {
    return new TextDecoder("windows-1252").decode(Uint8Array.from(bytes));
  } catch {
    return Buffer.from(bytes).toString("latin1");
  }
}

function parsePdfLiteralString(
  content: string,
  start: number,
): { bytes: number[]; next: number } {
  const bytes: number[] = [];
  let index = start + 1;
  let depth = 1;

  while (index < content.length) {
    const char = content[index];
    if (char === "\\") {
      index += 1;
      if (index >= content.length) break;
      const escaped = content[index];
      if (escaped === "n") {
        bytes.push(10);
        index += 1;
      } else if (escaped === "r") {
        bytes.push(13);
        index += 1;
      } else if (escaped === "t") {
        bytes.push(9);
        index += 1;
      } else if (escaped === "b") {
        bytes.push(8);
        index += 1;
      } else if (escaped === "f") {
        bytes.push(12);
        index += 1;
      } else if (escaped === "\r" || escaped === "\n") {
        if (escaped === "\r" && content[index + 1] === "\n") index += 1;
        index += 1;
      } else if (/[0-7]/.test(escaped)) {
        let octal = "";
        for (let count = 0; count < 3 && /[0-7]/.test(content[index] ?? ""); count += 1) {
          octal += content[index];
          index += 1;
        }
        bytes.push(parseInt(octal, 8) & 0xff);
      } else {
        bytes.push(escaped.charCodeAt(0) & 0xff);
        index += 1;
      }
      continue;
    }
    if (char === "(") {
      depth += 1;
      bytes.push(40);
      index += 1;
      continue;
    }
    if (char === ")") {
      depth -= 1;
      index += 1;
      if (depth === 0) break;
      bytes.push(41);
      continue;
    }
    bytes.push(char.charCodeAt(0) & 0xff);
    index += 1;
  }

  return { bytes, next: index };
}

function parsePdfHexString(content: string, start: number): { bytes: number[]; next: number } {
  let hex = "";
  let index = start + 1;
  while (index < content.length && content[index] !== ">") {
    const char = content[index];
    if (/[0-9a-fA-F]/.test(char)) hex += char;
    index += 1;
  }
  if (content[index] === ">") index += 1;
  if (hex.length % 2 === 1) hex += "0";
  const bytes: number[] = [];
  for (let position = 0; position < hex.length; position += 2) {
    bytes.push(parseInt(hex.slice(position, position + 2), 16));
  }
  return { bytes, next: index };
}

function isPdfDelimiter(char: string): boolean {
  return /[\s()<>\[\]{}/%]/.test(char);
}

function extractPdfContentText(
  content: string,
  fontMaps: Map<number, PdfCMap>,
  fontNames: Map<string, number>,
): string {
  let output = "";
  let index = 0;
  let operands: PdfOperand[] = [];
  let currentFont: PdfCMap | null = null;

  const append = (text: string, newline = false) => {
    if (!text) return;
    if (newline && output && !output.endsWith("\n")) output += "\n";
    output += text;
  };

  const parseArray = (): { items: Array<{ type: "string"; bytes: number[] } | { type: "number"; value: number }>; next: number } => {
    const items: Array<{ type: "string"; bytes: number[] } | { type: "number"; value: number }> = [];
    let cursor = index + 1;
    while (cursor < content.length) {
      while (cursor < content.length && /\s/.test(content[cursor])) cursor += 1;
      if (cursor >= content.length) break;
      const char = content[cursor];
      if (char === "]") {
        cursor += 1;
        break;
      }
      if (char === "(") {
        const parsed = parsePdfLiteralString(content, cursor);
        items.push({ type: "string", bytes: parsed.bytes });
        cursor = parsed.next;
        continue;
      }
      if (char === "<" && content[cursor + 1] !== "<") {
        const parsed = parsePdfHexString(content, cursor);
        items.push({ type: "string", bytes: parsed.bytes });
        cursor = parsed.next;
        continue;
      }
      if (char === "<" && content[cursor + 1] === "<") {
        cursor += 2;
        while (cursor + 1 < content.length && !(content[cursor] === ">" && content[cursor + 1] === ">")) {
          cursor += 1;
        }
        cursor += 2;
        continue;
      }
      if (char === "/") {
        cursor += 1;
        while (cursor < content.length && !isPdfDelimiter(content[cursor])) cursor += 1;
        continue;
      }
      const start = cursor;
      while (cursor < content.length && !isPdfDelimiter(content[cursor])) cursor += 1;
      const token = content.slice(start, cursor);
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
        items.push({ type: "number", value: Number(token) });
      }
      if (cursor === start) cursor += 1;
    }
    return { items, next: cursor };
  };

  while (index < content.length) {
    const char = content[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "%") {
      while (index < content.length && content[index] !== "\n") index += 1;
      continue;
    }
    if (char === "(") {
      const parsed = parsePdfLiteralString(content, index);
      operands.push({ type: "string", bytes: parsed.bytes });
      index = parsed.next;
      continue;
    }
    if (char === "<" && content[index + 1] !== "<") {
      const parsed = parsePdfHexString(content, index);
      operands.push({ type: "string", bytes: parsed.bytes });
      index = parsed.next;
      continue;
    }
    if (char === "<" && content[index + 1] === "<") {
      index += 2;
      while (index + 1 < content.length && !(content[index] === ">" && content[index + 1] === ">")) {
        index += 1;
      }
      index += 2;
      continue;
    }
    if (char === "[") {
      const parsed = parseArray();
      operands.push({ type: "array", items: parsed.items });
      index = parsed.next;
      continue;
    }
    if (char === "/") {
      let cursor = index + 1;
      while (cursor < content.length && !isPdfDelimiter(content[cursor])) cursor += 1;
      operands.push({ type: "name", value: content.slice(index + 1, cursor) });
      index = cursor;
      continue;
    }
    if (char === "]" || char === "{" || char === "}") {
      index += 1;
      continue;
    }

    const start = index;
    while (index < content.length && !isPdfDelimiter(content[index])) index += 1;
    const token = content.slice(start, index);
    if (!token) {
      index += 1;
      continue;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
      operands.push({ type: "number", value: Number(token) });
      continue;
    }

    if (token === "Tf") {
      const fontName = [...operands].reverse().find((entry) => entry.type === "name");
      const fontNumber = fontName && fontName.type === "name" ? fontNames.get(fontName.value) : undefined;
      currentFont = fontNumber !== undefined ? (fontMaps.get(fontNumber) ?? null) : null;
      operands = [];
      continue;
    }
    if (token === "Tj") {
      const value = [...operands].reverse().find((entry) => entry.type === "string");
      if (value && value.type === "string") {
        append(decodePdfTextBytes(value.bytes, currentFont));
      }
      operands = [];
      continue;
    }
    if (token === "TJ") {
      const array = [...operands].reverse().find((entry) => entry.type === "array");
      if (array && array.type === "array") {
        let text = "";
        for (const item of array.items) {
          if (item.type === "string") {
            text += decodePdfTextBytes(item.bytes, currentFont);
          } else if (item.value < -180) {
            text += " ";
          }
        }
        append(text);
      }
      operands = [];
      continue;
    }
    if (token === "'" || token === '"') {
      const value = [...operands].reverse().find((entry) => entry.type === "string");
      if (value && value.type === "string") {
        append(decodePdfTextBytes(value.bytes, currentFont), true);
      }
      operands = [];
      continue;
    }
    if (token === "Td" || token === "TD" || token === "T*" || token === "Tm") {
      if (output && !output.endsWith("\n")) output += "\n";
      operands = [];
      continue;
    }
    if (token === "BI") {
      const endImage = content.indexOf("EI", index);
      index = endImage === -1 ? content.length : endImage + 2;
      operands = [];
      continue;
    }
    if (token === "true" || token === "false" || token === "null") {
      continue;
    }
    operands = [];
  }

  return output;
}

function extractPdf(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const headerIndex = buffer.subarray(0, 1024).toString("latin1").indexOf("%PDF-");
  if (headerIndex === -1) {
    throw new KnowledgeExtractionError("This PDF file could not be read.");
  }

  const objects = parsePdfObjects(buffer);
  if (objects.size === 0) {
    throw new KnowledgeExtractionError("This PDF file could not be read.");
  }

  const fontMaps = new Map<number, PdfCMap>();
  const fontNames = new Map<string, number>();

  for (const object of objects.values()) {
    const toUnicodeRef = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(object.dict);
    if (toUnicodeRef) {
      const cmapObject = objects.get(Number(toUnicodeRef[1]));
      if (cmapObject?.decoded && /beginbf(?:char|range)/.test(cmapObject.decoded)) {
        fontMaps.set(object.number, parsePdfCMap(cmapObject.decoded));
      }
    }
  }

  for (const object of objects.values()) {
    const fontBlockPattern = /\/Font\s*<<([\s\S]*?)>>/g;
    let block: RegExpExecArray | null;
    while ((block = fontBlockPattern.exec(object.dict))) {
      const pairPattern = /\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+\d+\s+R/g;
      let pair: RegExpExecArray | null;
      while ((pair = pairPattern.exec(block[1]))) {
        if (!fontNames.has(pair[1])) fontNames.set(pair[1], Number(pair[2]));
      }
    }
  }

  const textParts: string[] = [];
  for (const object of objects.values()) {
    if (!object.decoded) continue;
    if (/\/Subtype\s*\/Image\b/.test(object.dict)) continue;
    if (/\/Type\s*\/(?:XRef|ObjStm|Metadata)\b/.test(object.dict)) continue;
    if (!/(?:BT|ET|Tj|TJ|Tf)\b/.test(object.decoded)) continue;
    const extracted = extractPdfContentText(object.decoded, fontMaps, fontNames);
    if (extracted.trim()) textParts.push(extracted);
  }

  return normalizeExtractedText(textParts.join("\n"));
}

export function extractKnowledgeText(
  kind: KnowledgeFileKind,
  bytes: Uint8Array,
): string {
  if (bytes.length === 0) return "";
  if (kind === "txt") return extractTxt(bytes);
  if (kind === "docx") return extractDocx(bytes);
  return extractPdf(bytes);
}
