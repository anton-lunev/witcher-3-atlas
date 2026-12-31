import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { hashedName } from "../../tools/hash.ts";
import { readHeaders } from "../../tools/headers.ts";
import { packScene } from "../../tools/scene/pack.ts";
import { shareSceneFiles, stageScenes } from "../../tools/scene/stage.ts";
import { tempDir } from "../extraction/helpers.ts";
import { source } from "./source.ts";

function packs() {
  const out = tempDir("atlas-stage-");
  const root = join(out, "scenes");
  const input = join(out, "input");
  const regions = ["kaer-morhen", "skellige"].map((id) => {
    const pack = packScene(source({ region: id }));
    const dir = join(input, id);
    mkdirSync(dir, { recursive: true });
    for (const [name, bytes] of pack.files) writeFileSync(join(dir, name), bytes);
    return { id, scene: `scenes/${id}/${pack.manifest}` };
  });
  const entry = join(out, "atlas.json");
  writeFileSync(entry, JSON.stringify({ regions }));
  return { out, root, input, regions, entry };
}

test("local staging shares identical art and preserves the original packs behind an old junction", () => {
  const { out, root, input, regions, entry } = packs();
  symlinkSync(input, root, "junction");
  mkdirSync(join(input, "creatures"));
  writeFileSync(join(input, "creatures", "index.json"), "{}");
  stageScenes(input, out);
  shareSceneFiles(out);
  const atlas = readFileSync(entry, "utf8");
  const staged: { regions: typeof regions } = JSON.parse(atlas);
  const shared = join(root, "shared");
  expect(readdirSync(shared)).toHaveLength(4);
  for (const { id, scene } of staged.regions) {
    const file = join(out, scene);
    const bytes = readFileSync(file);
    expect(scene).toBe(`scenes/${id}/${hashedName("scene", "json", bytes)}`);
    for (const name of readdirSync(shared)) {
      expect(bytes.toString()).toContain(`"../shared/${name}"`);
      expect(readFileSync(join(shared, name))).toEqual(readFileSync(join(input, id, name)));
      expect(existsSync(join(dirname(file), name))).toBe(false);
    }
    expect(readdirSync(dirname(file)).filter((path) => path.startsWith("scene."))).toHaveLength(1);
  }
  expect(readFileSync(join(root, "creatures", "index.json"), "utf8")).toBe("{}");
  shareSceneFiles(out);
  expect(readFileSync(entry, "utf8")).toBe(atlas);
  stageScenes(input, out);
  expect(existsSync(join(root, "shared"))).toBe(false);
});

test("an existing shared pack is reused and a conflicting one fails before removing source files", () => {
  const { out, root, input, regions, entry } = packs();
  const dir = join(input, regions[0]!.id);
  const name = readdirSync(dir).find((file) => file.startsWith("trees."))!;
  mkdirSync(join(input, "shared"));
  copyFileSync(join(dir, name), join(input, "shared", name));
  stageScenes(input, out);
  writeFileSync(join(root, "shared", name), "corrupt");
  expect(() => shareSceneFiles(out)).toThrow("Conflicting pack");
  expect(JSON.parse(readFileSync(entry, "utf8"))).toEqual({ regions });
  expect(existsSync(join(root, regions[0]!.id, name))).toBe(true);
  stageScenes(input, out);
  shareSceneFiles(out);
  expect(readFileSync(join(root, "shared", name))).toEqual(readFileSync(join(dir, name)));
});

test("staging cannot overwrite an unrelated directory or optimize through a link", () => {
  const { out, root, input } = packs();
  mkdirSync(root);
  expect(() => stageScenes(input, out)).toThrow("Refusing to replace");
  const dest = tempDir("atlas-linked-");
  symlinkSync(input, join(dest, "scenes"), "junction");
  expect(() => shareSceneFiles(dest)).toThrow("Cannot optimize linked scene");
});

test("fingerprinted packs are immutable while the indexes pointing to them revalidate", () => {
  const headers = readHeaders("public");
  const cache = (path: string) => Object.fromEntries(headers(path))["Cache-Control"];
  for (const path of [
    "/scenes/kaer-morhen/scene.10b035b5602ed137.json",
    "/scenes/shared/trees.10b035b5602ed137.bin",
    "/scenes/shared/surfaces.5a66e3621ca2bd60.webp",
    "/scenes/creatures/bears.10b035b5602ed137.bin",
  ])
    expect(cache(path)).toBe("public, max-age=31536000, immutable");
  for (const path of ["/atlas.json", "/scenes/creatures/index.json"])
    expect(cache(path)).toBe("public, max-age=0, must-revalidate");
});
