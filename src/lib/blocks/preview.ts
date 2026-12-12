/**
 * Pure link-preview helpers shared by the server fetcher and the tests.
 *
 * No Node-only imports here: the SSRF classifier works on the IP strings that
 * `dns.lookup` returns, so it can be unit tested without network access.
 */

export type LinkPreviewData = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
};

export const EMPTY_PREVIEW: LinkPreviewData = {
  title: null,
  description: null,
  imageUrl: null,
};

export type PreviewFields = {
  title?: string;
  description?: string;
  imageUrl?: string;
};

/** True when a link block already has all the preview fields it can show. */
export function previewComplete(block: PreviewFields): boolean {
  return Boolean(block.title && block.description && block.imageUrl);
}

/**
 * Fills the missing preview fields of a link block. Author-supplied values
 * always win, and `undefined` never overwrites an existing field.
 */
export function mergePreview<T extends object>(
  block: T,
  preview: LinkPreviewData | null | undefined,
): T & PreviewFields {
  if (!preview) return block as T & PreviewFields;

  const fields = block as PreviewFields;
  return {
    ...block,
    title: fields.title ?? preview.title ?? undefined,
    description: fields.description ?? preview.description ?? undefined,
    imageUrl: fields.imageUrl ?? preview.imageUrl ?? undefined,
  };
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;

  const text = parts.map((part) => part.trim());
  if (text.some((part) => !/^\d{1,3}$/.test(part) || /^0\d+$/.test(part))) {
    return null;
  }

  const numbers = text.map(Number);
  if (numbers.some((part) => part < 0 || part > 255)) return null;
  return numbers;
}

const BLOCKED_IPV4_RANGES: ReadonlyArray<[string, number]> = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (cloud metadata lives here)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function ipv4Number(parts: number[]): number {
  return (
    (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0)
  );
}

function isPrivateV4(parts: number[]): boolean {
  const value = ipv4Number(parts);
  for (const [base, bits] of BLOCKED_IPV4_RANGES) {
    const baseParts = base.split(".").map(Number);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    if ((value & mask) === (ipv4Number(baseParts) & mask)) return true;
  }
  return false;
}

function ipv6Hextets(address: string): number[] | null {
  let text = address.toLowerCase().split("%")[0];

  // An embedded dotted IPv4 tail (::ffff:192.168.1.1) becomes two hextets.
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":");
    const tail = ipv4Parts(text.slice(lastColon + 1));
    if (!tail) return null;
    const high = ((tail[0] << 8) | tail[1]).toString(16);
    const low = ((tail[2] << 8) | tail[3]).toString(16);
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;

  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];

  if (halves.length === 1 && head.length !== 8) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;

  const groups = [
    ...head,
    ...(halves.length === 2 ? Array<string>(missing).fill("0") : []),
    ...tail,
  ];
  if (groups.length !== 8) return null;

  const numbers = groups.map((group) =>
    /^[0-9a-f]{1,4}$/.test(group) ? Number.parseInt(group, 16) : NaN,
  );
  return numbers.some((part) => Number.isNaN(part)) ? null : numbers;
}

function isPrivateV6(parts: number[]): boolean {
  const [first, second] = parts;

  // :: (unspecified) and ::1 (loopback)
  if (parts.every((part) => part === 0)) return true;
  if (parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1) {
    return true;
  }

  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (deprecated compatible)
  const mapped =
    parts.slice(0, 5).every((part) => part === 0) &&
    (parts[5] === 0xffff || parts[5] === 0);
  if (mapped) {
    return isPrivateV4([
      (parts[6] >> 8) & 0xff,
      parts[6] & 0xff,
      (parts[7] >> 8) & 0xff,
      parts[7] & 0xff,
    ]);
  }

  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (first === 0x2001 && second === 0x0db8) return true; // documentation
  if (first === 0x2001 && second === 0x0000) return true; // Teredo
  if (first === 0x2002) return true; // 6to4
  if (first === 0x0064 && second === 0xff9b) return true; // NAT64

  return false;
}

/**
 * True for private, loopback, link-local, multicast and reserved addresses.
 * Used on every DNS answer and on every redirect target.
 */
export function isPrivateAddress(address: string): boolean {
  const value = address.trim().replace(/^\[|\]$/g, "");
  if (!value) return true;

  const v4 = ipv4Parts(value);
  if (v4) return isPrivateV4(v4);

  if (value.includes(":")) {
    const v6 = ipv6Hextets(value);
    return v6 ? isPrivateV6(v6) : true;
  }

  return false;
}

/** Localhost aliases and other names that must never be fetched. */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".lan")) return true;
  if (host.endsWith(".internal") || host.endsWith(".home.arpa")) return true;
  if (host === "metadata.google.internal") return true;
  if (host === "0.0.0.0" || host === "::" || host === "::1") return true;
  return false;
}
