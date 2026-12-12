import assert from "node:assert/strict";
import test from "node:test";

import {
  isBlockedHostname,
  isPrivateAddress,
  mergePreview,
  previewComplete,
} from "@/lib/blocks/preview";

test("blocks private, loopback, link-local and reserved IPv4 addresses", () => {
  for (const address of [
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.2.10",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "255.255.255.255",
  ]) {
    assert.equal(isPrivateAddress(address), true, `${address} must be blocked`);
  }
});

test("allows public IPv4 addresses", () => {
  for (const address of ["1.1.1.1", "8.8.8.8", "172.32.0.1", "93.184.216.34"]) {
    assert.equal(
      isPrivateAddress(address),
      false,
      `${address} must be allowed`,
    );
  }
});

test("blocks private, loopback, link-local and mapped IPv6 addresses", () => {
  for (const address of [
    "::",
    "::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "fec0::1",
    "ff02::1",
    "::ffff:192.168.1.1",
    "::ffff:10.0.0.1",
    "[::1]",
    "2001:db8::1",
    "2002:c000:0201::1",
    "64:ff9b::10.0.0.1",
  ]) {
    assert.equal(isPrivateAddress(address), true, `${address} must be blocked`);
  }
});

test("allows the public IPv6 internet", () => {
  for (const address of [
    "2001:4860:4860::8888",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
  ]) {
    assert.equal(
      isPrivateAddress(address),
      false,
      `${address} must be allowed`,
    );
  }
});

test("blocks local hostnames and metadata aliases", () => {
  for (const host of [
    "localhost",
    "api.localhost",
    "printer.local",
    "service.internal",
    "router.lan",
    "metadata.google.internal",
    "0.0.0.0",
    "::1",
  ]) {
    assert.equal(isBlockedHostname(host), true, `${host} must be blocked`);
  }

  for (const host of ["example.com", "www.fusionbotai.com", "8.8.8.8"]) {
    assert.equal(isBlockedHostname(host), false, `${host} must be allowed`);
  }
});

test("mergePreview only fills missing fields", () => {
  const preview = {
    title: "Fetched title",
    description: "Fetched description",
    imageUrl: "https://example.com/image.png",
  };

  assert.deepEqual(
    mergePreview({ type: "link", url: "https://example.com" }, preview),
    { type: "link", url: "https://example.com", ...preview },
  );

  assert.deepEqual(
    mergePreview(
      {
        type: "link",
        url: "https://example.com",
        title: "Author title",
      },
      preview,
    ),
    {
      type: "link",
      url: "https://example.com",
      title: "Author title",
      description: preview.description,
      imageUrl: preview.imageUrl,
    },
  );

  assert.deepEqual(
    mergePreview({ type: "link", url: "https://example.com" }, null),
    { type: "link", url: "https://example.com" },
  );
});

test("previewComplete requires every preview field", () => {
  assert.equal(previewComplete({}), false);
  assert.equal(previewComplete({ title: "Only a title" }), false);
  assert.equal(
    previewComplete({
      title: "Title",
      description: "Description",
      imageUrl: "https://example.com/image.png",
    }),
    true,
  );
});
