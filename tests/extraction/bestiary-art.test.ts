import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { blankArt, ICON_FOLDER, writeBestiaryArt } from "../../tools/extract/bestiary-art.ts";
import { readBestiary } from "../../tools/extract/bestiary.ts";
import type { TextureCache } from "../../tools/extract/textures.ts";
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

test("a missing picture and a blank icon are unresolved rows and count in the coverage", () => {
  expect(result.art.get(HOUND_GUID)).toEqual({ icon: undefined, picture: undefined });
  const hound = result.report.unresolved.filter(
    ({ kind, reference }) => kind === "bestiary-art" && reference === "FixtureHound",
  );
  expect(hound.map(({ reason }) => reason)).toEqual([
    expect.stringMatching(
      /bestiary_fixture_hound\.png: blank: its brightest 1 % reaches 0 over black$/,
    ),
    expect.stringMatching(/is not in the texture cache$/),
  ]);
  expect(result.report.sources).toContainEqual(
    expect.objectContaining({
      family: "bestiary-art",
      found: 6,
      emitted: 4,
      skipped: [
        { reason: "blank", count: 1 },
        { reason: "not in the texture cache", count: 1 },
      ],
    }),
  );
  expect([...result.sizes.keys()].some((file) => file.includes("hound"))).toBe(false);
});

test("each entry sharing a blank or undecodable texture gets its own unresolved row", async () => {
  await withStageContext({}, async (context) => {
    const wolf = readBestiary(context.game).creatures.find(({ guid }) => guid === WOLF_GUID)!;
    const textures: TextureCache = {
      ...context.textures,
      decode(entry) {
        if (entry.path.startsWith(ICON_FOLDER)) throw new Error("broken icon");
        return { width: 1, height: 1, rgba: new Uint8Array(4) };
      },
    };
    await writeBestiaryArt({ ...context, textures }, [
      wolf,
      { ...wolf, guid: HOUND_GUID, tag: "FixtureHound" },
    ]);
    const report = context.coverage.build("fixture");
    expect(report.sources).toEqual([
      {
        family: "bestiary-art",
        found: 4,
        emitted: 0,
        skipped: [
          { reason: "blank", count: 2 },
          { reason: "not decodable", count: 2 },
        ],
      },
    ]);
    for (const reference of [wolf.tag, "FixtureHound"]) {
      expect(
        report.unresolved.filter((row) => row.reference === reference).map((row) => row.reason),
      ).toEqual([expect.stringMatching(/broken icon$/), expect.stringContaining("blank:")]);
    }
  });
});

const square = (pixel: (index: number) => readonly [number, number, number, number]) =>
  new Uint8Array(Array.from({ length: 64 * 64 }, (_, index) => pixel(index)).flat());

test("art that stays dark over black, or is flat, is blank", () => {
  expect(blankArt(square(() => [255, 255, 255, 0]))).toBe(
    "blank: its brightest 1 % reaches 0 over black",
  );
  // Pixies' icon: a black silhouette whose colours vary by a few levels, on transparency.
  expect(blankArt(square((index) => (index % 2 === 0 ? [16, 12, 16, 255] : [0, 0, 0, 0])))).toBe(
    "blank: its brightest 1 % reaches 13 over black",
  );
  expect(blankArt(square(() => [200, 180, 160, 255]))).toBe(
    "blank: one flat brightness, 183 to 183 over black",
  );
});

test("a dark picture with shading or a faint glow is not blank", () => {
  // Shading up to an eighth of full brightness.
  expect(
    blankArt(square((index) => [(index % 64) / 2, (index % 64) / 2, (index % 64) / 2, 255])),
  ).toBeUndefined();
  // The red miasmal's locked art: a black figure in a grey glow at half opacity.
  expect(
    blankArt(square((index) => (index % 64 < 48 ? [0, 0, 0, 255] : [96, 96, 96, 128]))),
  ).toBeUndefined();
});

test("one percent must reach 20 over black, applying straight alpha once", () => {
  const glow = (count: number) =>
    square((index) => (index < count ? [40, 40, 40, 128] : [0, 0, 0, 255]));
  expect(blankArt(glow(1))).toContain("reaches 0");
  expect(blankArt(glow(40))).toContain("reaches 0");
  expect(blankArt(glow(41))).toBeUndefined();
  expect(blankArt(glow(1).subarray(0, 4 * 100))).toBeUndefined();
  expect(blankArt(glow(1).subarray(0, 4 * 4))).toBeUndefined();
  expect(blankArt(square((i) => [255, 255, 255, i % 2 === 0 ? 19 : 0]))).toContain("reaches 19");
});

test("a flat bright foreground with a transparent margin still has visible contrast", () => {
  expect(blankArt(square((i) => [255, 255, 255, i % 64 < 4 ? 0 : 255]))).toBeUndefined();
  expect(blankArt(square((i) => [255, 255, 255, i % 2 === 0 ? 247 : 255]))).toBeUndefined();
  expect(blankArt(square((i) => [255, 255, 255, i % 2 === 0 ? 248 : 255]))).toContain("flat");
});
