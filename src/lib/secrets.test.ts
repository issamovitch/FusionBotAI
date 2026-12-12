import assert from "node:assert/strict";
import test from "node:test";

import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  maskSecret,
} from "@/lib/secrets";

const KEY = "a".repeat(64);
const previous = process.env.ENCRYPTION_KEY;
process.env.ENCRYPTION_KEY = KEY;

test.after(() => {
  if (previous === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = previous;
});

test("secrets round-trip through AES-256-GCM", () => {
  const encrypted = encryptSecret("sk-test-1234567890");

  assert.equal(isEncryptedSecret(encrypted), true);
  assert.notEqual(encrypted, "sk-test-1234567890");
  assert.equal(decryptSecret(encrypted), "sk-test-1234567890");
});

test("each encryption uses a fresh IV", () => {
  const first = encryptSecret("same value");
  const second = encryptSecret("same value");
  assert.notEqual(first, second);
});

test("a modified ciphertext fails instead of returning garbage", () => {
  const encrypted = encryptSecret("secret");
  const parts = encrypted.split(".");
  const payload = parts[2];
  const tampered = `${parts[0]}.${parts[1]}.${payload.slice(0, -2)}AA`;

  assert.throws(() => decryptSecret(tampered));
});

test("legacy plaintext values still decrypt (and are used as-is)", () => {
  assert.equal(isEncryptedSecret("sk-legacy"), false);
  assert.equal(decryptSecret("sk-legacy"), "sk-legacy");
});

test("masking only exposes the last four characters", () => {
  const encrypted = encryptSecret("sk-abcdefgh1234");

  assert.equal(maskSecret(encrypted), "••••1234");
  assert.equal(maskSecret("abcd"), "••••");
  assert.equal(maskSecret(null), null);

  const noKey = encryptSecret("x");
  const original = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = "b".repeat(64);
  assert.equal(maskSecret(noKey), "••••");
  process.env.ENCRYPTION_KEY = original;
});
