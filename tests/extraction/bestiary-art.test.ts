import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { writeBestiaryArt } from "../../tools/extract/bestiary-art.ts";
import { readBestiary } from "../../tools/extract/bestiary.ts";
import { BAT_GUID, HOUND_GUID, WOLF_GUID } from "../../tools/fixtures/bestiary.ts";
import { withStageContext } from "./helpers.ts";

const result = await withStageContext({}, async (context) => {
  const creatures = readBestiary(context.game).creatures;
  const art = await writeBestiaryArt(context, creatures);
  const sizes = new Map<string, readonly [number | undefined, number | undefined]>();
  for (const file of new Set([...art.values()].flatMap(({ icon, picture }) => [icon, picture]))) {
    if (file === undefined) continue;
    const path = join(context.dataDir, file.replace(/^data\//, ""));
    const { width, height, hasAlpha, format } = await sharp(readFileSync(path)).metadata();
    expect({ hasAlpha, format }).toEqual({ hasAlpha: true, format: "webp" });
    sizes.set(file, [width, height]);
  }
  return { art, sizes, report: context.coverage.build("fixture") };
});

test("each entry gets its 64 × 64 icon and its picture as WebP", () => {
  const wolf = result.art.get(WOLF_GUID);
  expect(wolf?.icon).toMatch(/^data\/bestiary\/bestiary_fixture_wolf_icon\.[0-9a-f]{16}\.webp$/);
  expect(wolf?.picture).toMatch(
    /^data\/bestiary\/bestiary_fixture_wolf_picture\.[0-9a-f]{16}\.webp$/,
  );
  expect(result.sizes.get(wolf?.icon ?? "")).toEqual([64, 64]);
  expect(result.sizes.get(wolf?.picture ?? "")).toEqual([48, 48]);
});

test("an add-on entry finds its art in its add-on's folder", () => {
  const bat = result.art.get(BAT_GUID);
  expect(bat?.icon).toMatch(/bestiary_fixture_bat_icon/);
  expect(bat?.picture).toMatch(/bestiary_fixture_bat_picture/);
});

test("a missing picture is an unresolved row and counts in the coverage", () => {
  expect(result.art.get(HOUND_GUID)?.picture).toBeUndefined();
  expect(result.art.get(HOUND_GUID)?.icon).toBeDefined();
  expect(result.report.unresolved).toContainEqual(
    expect.objectContaining({ kind: "bestiary-art", reference: "FixtureHound" }),
  );
  expect(result.report.sources).toContainEqual(
    expect.objectContaining({ family: "bestiary-art", found: 6, emitted: 5 }),
  );
});
