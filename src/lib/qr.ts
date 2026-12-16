/**
 * Small dependency-free QR Code encoder (byte mode, versions 1-10, ECC M).
 *
 * Used by Tools → QR Code to render the bot's widget / full-screen page link.
 * Returns a square boolean matrix where `true` is a dark module (no quiet
 * zone). Rendering helpers add the required 4-module quiet zone.
 */

export type QrErrorCorrection = "L" | "M" | "Q" | "H";

const MAX_VERSION = 10;

const ECC_CODEWORDS_PER_BLOCK: Record<QrErrorCorrection, number[]> = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
};

const NUM_ERROR_CORRECTION_BLOCKS: Record<QrErrorCorrection, number[]> = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
};

const FORMAT_BITS: Record<QrErrorCorrection, number> = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2,
};

// GF(256) with primitive polynomial 0x11D.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMultiply(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function reedSolomonDivisor(degree: number): number[] {
  // High-to-low coefficients, leading coefficient 1.
  let generator = [1];
  for (let i = 0; i < degree; i += 1) {
    const root = GF_EXP[i];
    const next = new Array<number>(generator.length + 1).fill(0);
    for (let j = 0; j < generator.length; j += 1) {
      next[j] ^= generator[j];
      next[j + 1] ^= gfMultiply(generator[j], root);
    }
    generator = next;
  }
  return generator;
}

function reedSolomonRemainder(
  data: number[],
  generator: number[],
): number[] {
  const degree = generator.length - 1;
  const remainder = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let i = 0; i < degree; i += 1) {
      remainder[i] ^= gfMultiply(generator[i + 1], factor);
    }
  }
  return remainder;
}

function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function dataCapacityBits(version: number, level: QrErrorCorrection): number {
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const ecc =
    ECC_CODEWORDS_PER_BLOCK[level][version] *
    NUM_ERROR_CORRECTION_BLOCKS[level][version];
  return (rawCodewords - ecc) * 8;
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const step =
    version === 32
      ? 26
      : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = version * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos);
  }
  return result;
}

function appendBits(bits: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
}

function bitAt(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

function addEccAndInterleave(
  data: number[],
  version: number,
  level: QrErrorCorrection,
): number[] {
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[level][version];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[level][version];
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const divisor = reedSolomonDivisor(blockEccLen);
  const blocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < numBlocks; i += 1) {
    const dataLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
    const block = data.slice(offset, offset + dataLen);
    offset += dataLen;
    const ecc = reedSolomonRemainder(block, divisor);
    if (i < numShortBlocks) block.push(0);
    blocks.push(block.concat(ecc));
  }

  const result: number[] = [];
  for (let i = 0; i < blocks[0].length; i += 1) {
    for (let j = 0; j < blocks.length; j += 1) {
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) {
        result.push(blocks[j][i]);
      }
    }
  }
  return result;
}

function encodeDataCodewords(
  bytes: Uint8Array,
  version: number,
  level: QrErrorCorrection,
): number[] {
  const capacityBits = dataCapacityBits(version, level);
  const bits: number[] = [];

  appendBits(bits, 0b0100, 4); // byte mode
  appendBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) appendBits(bits, byte, 8);

  appendBits(bits, 0, Math.min(4, capacityBits - bits.length));
  appendBits(bits, 0, (8 - (bits.length % 8)) % 8);

  let padByte = 0xec;
  while (bits.length < capacityBits) {
    appendBits(bits, padByte, 8);
    padByte ^= 0xec ^ 0x11;
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) {
      byte = (byte << 1) | bits[i + j];
    }
    codewords.push(byte);
  }
  return codewords;
}

export class QrTooLongError extends Error {
  constructor() {
    super("This link is too long to fit in a QR code.");
    this.name = "QrTooLongError";
  }
}

/**
 * Encodes text as a QR Code matrix (dark = true). Uses error correction M
 * and automatically picks the smallest QR version that fits (1-10).
 */
export function encodeQr(
  text: string,
  level: QrErrorCorrection = "M",
): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length === 0) throw new Error("Nothing to encode.");

  let version = 0;
  for (let candidate = 1; candidate <= MAX_VERSION; candidate += 1) {
    const countBits = candidate <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + bytes.length * 8;
    if (neededBits <= dataCapacityBits(candidate, level)) {
      version = candidate;
      break;
    }
  }
  if (!version) throw new QrTooLongError();

  const dataCodewords = encodeDataCodewords(bytes, version, level);
  const allCodewords = addEccAndInterleave(dataCodewords, version, level);

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );

  function setFunction(x: number, y: number, dark: boolean): void {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = dark;
    isFunction[y][x] = true;
  }

  function drawFinder(cx: number, cy: number): void {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  }

  function drawAlignment(cx: number, cy: number): void {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, dist !== 1);
      }
    }
  }

  function drawFormatBits(mask: number): void {
    const data = (FORMAT_BITS[level] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i += 1) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    const bits = ((data << 10) | rem) ^ 0x5412;

    for (let i = 0; i <= 5; i += 1) setFunction(8, i, bitAt(bits, i));
    setFunction(8, 7, bitAt(bits, 6));
    setFunction(8, 8, bitAt(bits, 7));
    setFunction(7, 8, bitAt(bits, 8));
    for (let i = 9; i < 15; i += 1) {
      setFunction(14 - i, 8, bitAt(bits, i));
    }

    for (let i = 0; i < 8; i += 1) {
      setFunction(size - 1 - i, 8, bitAt(bits, i));
    }
    for (let i = 8; i < 15; i += 1) {
      setFunction(8, size - 15 + i, bitAt(bits, i));
    }
    setFunction(8, size - 8, true);
  }

  function drawVersion(): void {
    if (version < 7) return;
    let rem = version;
    for (let i = 0; i < 12; i += 1) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const dark = bitAt(bits, i);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, dark);
      setFunction(b, a, dark);
    }
  }

  // Function patterns (timing first, then finders/alignment overwrite corners).
  for (let i = 0; i < size; i += 1) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  const align = alignmentPositions(version);
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      const last = align.length - 1;
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === last) ||
        (i === last && j === 0)
      ) {
        continue;
      }
      drawAlignment(align[i], align[j]);
    }
  }

  // Fixed mask 0 is valid for every symbol; reserve format bits for it.
  const mask = 0;
  drawFormatBits(mask);
  drawVersion();

  // Place data bits in the zig-zag pattern.
  const totalBits = allCodewords.length * 8;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y][x] && bitIndex < totalBits) {
          modules[y][x] = bitAt(
            allCodewords[bitIndex >>> 3],
            7 - (bitIndex & 7),
          );
          bitIndex += 1;
        }
      }
    }
  }

  // Apply mask pattern 0: (x + y) % 2 == 0.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isFunction[y][x] && (x + y) % 2 === 0) {
        modules[y][x] = !modules[y][x];
      }
    }
  }

  return modules;
}

export type QrRenderOptions = {
  size: number;
  foreground: string;
  background: string;
  /** Quiet zone in modules. QR requires at least 4. */
  margin?: number;
};

/** SVG markup for a QR matrix, including the quiet zone. */
export function qrSvgMarkup(
  matrix: boolean[][],
  { size, foreground, background, margin = 4 }: QrRenderOptions,
): string {
  const modules = matrix.length;
  const total = modules + margin * 2;
  const parts: string[] = [];
  for (let y = 0; y < modules; y += 1) {
    let x = 0;
    while (x < modules) {
      if (!matrix[y][x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < modules && matrix[y][x + run]) run += 1;
      parts.push(`M${x + margin} ${y + margin}h${run}v1h-${run}z`);
      x += run;
    }
  }
  const path = parts.join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${background}"/>` +
    `<path d="${path}" fill="${foreground}"/>` +
    `</svg>`
  );
}
