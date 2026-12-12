import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scaleFixture } from "../../tools/fixtures/scale.ts";

it("rejects unsafe fixture paths and links before changing the extraction", async () => {
  const root = mkdtempSync(join(import.meta.dirname, "scale-"));
  try {
    const out = join(root, "public");
    mkdirSync(join(out, "data"), { recursive: true });
    const entry = join(out, "atlas.json");
    const outside = join(root, "outside");
    writeFileSync(outside, "untouched");
    const write = (id: string, manifest: string) =>
      writeFileSync(entry, JSON.stringify({ regions: [{ id, manifest }], locales: [] }));
    write("../../elsewhere", "data/manifest.json");
    await expect(scaleFixture(out)).rejects.toThrow("one-region fixture");
    write("fixture-land", "data/../../outside");
    await expect(scaleFixture(out)).rejects.toThrow("invalid fixture path");
    linkSync(outside, join(out, "data", "linked"));
    await expect(scaleFixture(out)).rejects.toThrow("linked fixture path");
    expect(readFileSync(outside, "utf8")).toBe("untouched");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
