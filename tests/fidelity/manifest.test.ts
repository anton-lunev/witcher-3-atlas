import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { loadManifest } from "../../tools/fidelity/manifest.ts";
import { tempDir } from "../extraction/helpers.ts";

const png = () =>
  sharp({
    create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
const ENTRY = {
  id: "pins/Whetstone/map",
  group: "app pins map",
  reference: "pins/Whetstone-map@{ratio}.png",
  ratios: [1, 2],
  target: { _tag: "Box", name: "pins/Whetstone/map" },
  align: "anchor",
  radius: 2,
  judgement: {
    _tag: "Calibrated",
    pixel: 24,
    calibration: { "1": { share: 0.05, ssim: 0.9 }, "2": { share: 0.04, ssim: 0.92 } },
  },
};
const folderWith = async (
  entries: ReadonlyArray<unknown>,
  files: ReadonlyArray<string>,
  exemptions?: ReadonlyArray<unknown>,
): Promise<string> => {
  // removed when the test file ends (Global Constraints: never mkdtempSync)
  const folder = tempDir("fidelity-");
  const manifest = { version: 1, entries, ...(exemptions === undefined ? {} : { exemptions }) };
  writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest));
  for (const file of files) {
    const path = join(folder, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await png());
  }
  return folder;
};
const BOTH = ["pins/Whetstone-map@1.png", "pins/Whetstone-map@2.png"];

test("a folder with its manifest and every reference loads", async () => {
  const manifest = await loadManifest(await folderWith([ENTRY], BOTH));
  expect(manifest.entries.map((entry) => entry.id)).toEqual(["pins/Whetstone/map"]);
});

test("two entries with one ID, a missing calibration and a missing file are refused by name", async () => {
  await expect(loadManifest(await folderWith([ENTRY, ENTRY], BOTH))).rejects.toThrow(
    "pins/Whetstone/map",
  );
  const noCalibration = {
    ...ENTRY,
    judgement: { _tag: "Calibrated", pixel: 24, calibration: { "1": { share: 0.05, ssim: 0.9 } } },
  };
  await expect(loadManifest(await folderWith([noCalibration], BOTH))).rejects.toThrow(
    "pins/Whetstone/map",
  );
  await expect(loadManifest(await folderWith([ENTRY], BOTH.slice(0, 1)))).rejects.toThrow(
    "pins/Whetstone/map",
  );
});

const BADGE = { box: "pins/badge/rest", section: "12", reason: "the atlas's own cluster badge" };

test("an entry's exclusions, background and crop of the app's side, and the exemptions, load", async () => {
  const entry = {
    ...ENTRY,
    exclude: [{ x: 10, y: 4, width: 30, height: 12 }],
    background: [0, 0, 0],
    targetCrop: { x: 12, y: 12, width: 40, height: 40 },
  };
  const manifest = await loadManifest(await folderWith([entry], BOTH, [BADGE]));
  expect(manifest.entries[0]).toMatchObject({
    exclude: [{ x: 10, y: 4, width: 30, height: 12 }],
    background: [0, 0, 0],
    targetCrop: { x: 12, y: 12, width: 40, height: 40 },
  });
  expect(manifest.exemptions).toEqual([BADGE]);
  const outOfRange = { ...entry, background: [0, 0, 256] };
  await expect(loadManifest(await folderWith([outOfRange], BOTH))).rejects.toThrow("background");
});

test("a ratio listed twice, a box exempted twice and an exempt box with an entry are refused by name", async () => {
  await expect(
    loadManifest(await folderWith([{ ...ENTRY, ratios: [1, 1, 2] }], BOTH)),
  ).rejects.toThrow("pins/Whetstone/map: a ratio is listed twice");
  await expect(loadManifest(await folderWith([ENTRY], BOTH, [BADGE, BADGE]))).rejects.toThrow(
    "pins/badge/rest: a second exemption",
  );
  const exemptAndCompared = { box: "pins/Whetstone/map", section: "12", reason: "none" };
  await expect(loadManifest(await folderWith([ENTRY], BOTH, [exemptAndCompared]))).rejects.toThrow(
    "pins/Whetstone/map: exempt, but an entry compares it",
  );
  await expect(
    loadManifest(await folderWith([ENTRY], BOTH, [{ ...BADGE, section: "the badge" }])),
  ).rejects.toThrow("section");
});
