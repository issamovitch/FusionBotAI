/**
 * Encrypt/decrypt secrets that must be stored in the database (agency API
 * keys). AES-256-GCM with a random IV per value and an authentication tag, so
 * tampering or a wrong key fails instead of returning garbage.
 *
 * Values written before this helper existed are plaintext; `decryptSecret`
 * returns them unchanged, and the next save re-encrypts them.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const PREFIX = "enc:v1:";
const IV_BYTES = 12;

function encryptionKey(): Buffer {
  const raw = (process.env.ENCRYPTION_KEY ?? "").trim();
  if (!raw) throw new Error("ENCRYPTION_KEY is not set.");

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  const base64 = Buffer.from(raw, "base64");
  if (base64.length === 32 && base64.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")) {
    return base64;
  }

  // Any other passphrase: derive a stable 32-byte key.
  return createHash("sha256").update(raw).digest();
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(value: string): string {
  if (!isEncryptedSecret(value)) return value;

  const parts = value.slice(PREFIX.length).split(".");
  if (parts.length !== 3) throw new Error("Stored secret is malformed.");

  const [iv, tag, payload] = parts;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));

  return Buffer.concat([
    decipher.update(Buffer.from(payload, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * Display form for a saved secret: only the last four characters. The plaintext
 * never leaves the server.
 */
export function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;

  let plain: string;
  try {
    plain = decryptSecret(value);
  } catch {
    // A key rotated since the secret was stored: still show that one exists.
    return "••••";
  }

  return plain.length <= 4 ? "••••" : `••••${plain.slice(-4)}`;
}
