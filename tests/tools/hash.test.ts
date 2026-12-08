import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { contentHash, directoryHash, writeHashed } from "../../tools/hash.ts";

const abc = new TextEncoder().encode("abc");

test("contentHash is the first 16 hex digits of SHA-256", () => {
  expect(contentHash(abc)).toBe("ba7816bf8f01cfea");
});

test("directoryHash does not depend on member order", () => {
  const a = { path: "0/0/0.webp", hash: "1111111111111111" };
  const b = { path: "0/0/1.webp", hash: "2222222222222222" };
  expect(directoryHash([a, b])).toBe(directoryHash([b, a]));
  expect(directoryHash([a, b])).not.toBe(directoryHash([a]));
  expect(directoryHash([a, b])).toMatch(/^[0-9a-f]{16}$/);
});

test("directoryHash hashes one tab-separated line per member, sorted by path", () => {
  const lines = "0/0/0.webp\t1111111111111111\n0/0/1.webp\t2222222222222222\n";
  const members = [
    { path: "0/0/1.webp", hash: "2222222222222222" },
    { path: "0/0/0.webp", hash: "1111111111111111" },
  ];
  expect(directoryHash(members)).toBe(contentHash(new TextEncoder().encode(lines)));
});

test("writeHashed puts the hash in the file name and creates the directory", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "atlas-")), "nested", "out");
  const name = writeHashed(dir, "features", "json", abc);
  expect(name).toBe("features.ba7816bf8f01cfea.json");
  expect(readdirSync(dir)).toEqual([name]);
  expect(readFileSync(join(dir, name), "utf8")).toBe("abc");
});
