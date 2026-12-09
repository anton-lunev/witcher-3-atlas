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
): Promise<string> => {
  // removed when the test file ends (Global Constraints: never mkdtempSync)
  const folder = tempDir("fidelity-");
  writeFileSync(join(folder, "manifest.json"), JSON.stringify({ version: 1, entries }));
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
