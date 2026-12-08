import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openGame, readGameBuild } from "../../tools/extract/game.ts";
import { writeBundle } from "../../tools/fixtures/write-bundle.ts";
import { caught, text } from "./helpers.ts";

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "atlas-game-"));
  const bundles = join(root, "content", "content0", "bundles");
  mkdirSync(bundles, { recursive: true });
  writeFileSync(
    join(bundles, "b.bundle"),
    writeBundle([
      { path: "shared/one.w2em", bytes: text("from b"), compression: 0 },
      { path: "only/b.w2em", bytes: text("b"), compression: 1 },
    ]),
  );
  writeFileSync(
    join(bundles, "a.bundle"),
    writeBundle([
      { path: "shared/one.w2em", bytes: text("from a"), compression: 0 },
      { path: "only/a.txt", bytes: text("a"), compression: 0 },
    ]),
  );
  writeFileSync(join(bundles, "notes.txt"), "not a bundle");
  return root;
};

test("bundles are listed by name and a duplicated path resolves to the first", () => {
  const game = openGame(makeRoot());
  expect(game.bundles).toEqual(["a.bundle", "b.bundle"]);
  expect(game.find("shared/one.w2em")?.bundle).toBe("a.bundle");
  expect(new TextDecoder().decode(game.read("shared/one.w2em"))).toBe("from a");
  expect(new TextDecoder().decode(game.read("only/b.w2em"))).toBe("b");
  game.close();
});

test("list returns each matching path once, sorted", () => {
  const game = openGame(makeRoot());
  expect(game.list(".w2em").map((resource) => [resource.bundle, resource.entry.path])).toEqual([
    ["b.bundle", "only/b.w2em"],
    ["a.bundle", "shared/one.w2em"],
  ]);
  game.close();
});

test("the data file paths are under content/content0", () => {
  const root = makeRoot();
  const game = openGame(root);
  expect(game.textureCache).toBe(join(root, "content", "content0", "texture.cache"));
  expect(game.stringTable("en")).toBe(join(root, "content", "content0", "en.w3strings"));
  game.close();
});

test("a missing resource and a missing bundles folder are named", () => {
  const game = openGame(makeRoot());
  expect(caught(() => game.read("no/such.w2em"))).toMatchObject({
    _tag: "MissingResource",
    depotPath: "no/such.w2em",
  });
  game.close();
  const empty = mkdtempSync(join(tmpdir(), "atlas-empty-"));
  expect(caught(() => openGame(empty))).toMatchObject({ _tag: "MissingResource" });
});

test("the build is read from the executable's FileVersion text", () => {
  const root = makeRoot();
  expect(readGameBuild(root)).toBe("unknown");
  const opened = openGame(root);
  expect(opened.build).toBe("unknown");
  opened.close();
  const key = Buffer.from("FileVersion\0", "utf16le");
  const value = Buffer.from("0.0.0.1(fixture)\0", "utf16le");
  // The key starts at offset 2 and ends at 26, so the value starts at 28.
  const exe = Buffer.concat([Buffer.alloc(2), key, Buffer.alloc(2), value, Buffer.alloc(8)]);
  mkdirSync(join(root, "bin", "x64"), { recursive: true });
  writeFileSync(join(root, "bin", "x64", "witcher3.exe"), exe);
  expect(readGameBuild(root)).toBe("0.0.0.1");
  mkdirSync(join(root, "bin", "x64_dx12"), { recursive: true });
  writeFileSync(
    join(root, "bin", "x64_dx12", "witcher3.exe"),
    Buffer.concat([Buffer.alloc(4), key, Buffer.from("9.9\0", "utf16le")]),
  );
  expect(readGameBuild(root)).toBe("9.9");
});
