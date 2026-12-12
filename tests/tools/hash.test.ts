import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { contentHash, directoryHash, writeHashed } from "../../tools/hash.ts";
import { tempDir, text } from "../extraction/helpers.ts";

test("the tile directory hash is stable across input order and changes with its files", () => {
  const a = { path: "0/0/0.webp", hash: "1111111111111111" };
  const b = { path: "0/0/1.webp", hash: "2222222222222222" };
  const lines = "0/0/0.webp\t1111111111111111\n0/0/1.webp\t2222222222222222\n";
  const hash = directoryHash([a, b]);
  expect(hash).toMatch(/^[0-9a-f]{16}$/);
  expect(hash).toBe(contentHash(text(lines)));
  expect(directoryHash([b, a])).toBe(hash);
  expect(directoryHash([a])).not.toBe(hash);
  expect(directoryHash([a, { ...b, hash: a.hash }])).not.toBe(hash);
});

test("the published filename includes the first 16 hex digits of the file's SHA-256", () => {
  const dir = join(tempDir(), "nested", "out");
  const publish = (body: string) => writeHashed(dir, "features", "json", text(body));
  const name = publish("abc");
  expect(name).toBe("features.ba7816bf8f01cfea.json");
  expect(publish("abc")).toBe(name);
  const changed = publish("abd");
  expect(changed).toBe("features.a52d159f262b2c6d.json");
  expect(readdirSync(dir).sort()).toEqual([name, changed].sort());
  expect(readFileSync(join(dir, name), "utf8")).toBe("abc");
  expect(readFileSync(join(dir, changed), "utf8")).toBe("abd");
});
