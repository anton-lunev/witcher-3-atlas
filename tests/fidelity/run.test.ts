import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { blank, type Rgba } from "../../tools/fidelity/image.ts";
import { FidelityEntry, FidelityManifest } from "../../tools/fidelity/manifest.ts";
import { compare } from "../../tools/fidelity/metrics.ts";
import {
  boxInCapture,
  comparisonInputs,
  optionsOf,
  type Result,
  resultsMarkdown,
  summaryLines,
  uncovered,
  unsafeOut,
} from "../../tools/fidelity/run.ts";
import { tempDir } from "../extraction/helpers.ts";

const decodeEntry = Schema.decodeUnknownSync(FidelityEntry);
const ENTRY = {
  id: "pins/label/rest",
  group: "app pins map",
  reference: "label@{ratio}.png",
  ratios: [1, 2, 3],
  target: { _tag: "Box", name: "pins/label/rest" },
  align: "anchor",
  radius: 2,
  judgement: { _tag: "Calibrated", pixel: 24, calibration: { "2": { share: 0, ssim: 1 } } },
};
const CALIBRATED = { _tag: "Calibrated", pixel: 24, calibration: { share: 0, ssim: 1 } } as const;
const FIXED = { _tag: "Fixed", pixel: 48, share: 0.2, ssim: 0.8 } as const;
const WHITE = [255, 255, 255, 255] as const;
const alphaAt = (image: Rgba, x: number, y: number): number =>
  image.data[(y * image.width + x) * 4 + 3] ?? -1;

test("a leading -- from pnpm is dropped, and the options are read either way", () => {
  const values = { "base-url": "http://localhost:4173", group: "pins" };
  expect(optionsOf(["--", "--base-url", "http://localhost:4173", "--group", "pins"])).toEqual(
    values,
  );
  expect(optionsOf(["--base-url", "http://localhost:4173", "--group", "pins"])).toEqual(values);
  expect(() => optionsOf(["--base", "x"])).toThrow();
});

test("--out is refused where emptying it could delete the repository, a reference or the game", () => {
  // removed when the test file ends (Global Constraints: never mkdtempSync)
  const root = tempDir("fidelity-out-");
  const repository = join(root, "repo");
  const work = join(root, "work");
  mkdirSync(join(repository, "reference", "ui-reference"), { recursive: true });
  mkdirSync(join(repository, "src"));
  mkdirSync(join(root, "elsewhere"));
  mkdirSync(work);
  const fidelityReference = join(root, "refs", "fidelity-reference");
  const kept = [fidelityReference, join(root, "game")];
  // A junction (a link on Linux and macOS) outside the repository that leads into it, and one
  // inside the repository that leads out of it.
  symlinkSync(join(repository, "src"), join(root, "link"), "junction");
  symlinkSync(join(root, "elsewhere"), join(repository, "src", "link"), "junction");
  const cases: ReadonlyArray<readonly [string, string | undefined]> = [
    [join(repository, "reference", "fidelity"), undefined],
    [join(root, "elsewhere", "fidelity"), undefined],
    [repository, "holds the repository"],
    [root, "holds the repository"],
    [join(repository, "src"), "not inside its git-ignored reference/ folder"],
    [join(repository, "reference"), "not inside"],
    [join(repository, "reference", "ui-reference"), "overlaps"],
    [join(repository, "reference", "ui-reference", "proto"), "overlaps"],
    [fidelityReference, "overlaps"],
    [join(fidelityReference, "x"), "overlaps"],
    [join(root, "refs"), "overlaps"],
    [join(root, "game", "out"), "overlaps"],
    [join(root, "link", "out"), "not inside"],
    [join(repository, "src", "link", "out"), "not inside"],
  ];
  // The same answers whether the tool runs from the repository or from elsewhere.
  for (const cwd of [repository, work]) {
    for (const [out, refusal] of cases) {
      const answer = unsafeOut(out, { repository, cwd, kept });
      if (refusal === undefined) expect(answer, out).toBeUndefined();
      else expect(answer, out).toContain(refusal);
    }
  }
  expect(unsafeOut(join(work, "out"), { repository, cwd: work, kept })).toBeUndefined();
  expect(unsafeOut(work, { repository, cwd: work, kept })).toContain("holds the working folder");
});

test("excluded rectangles are blanked in both images, or only in the app's against a screenshot", () => {
  const entry = decodeEntry({ ...ENTRY, exclude: [{ x: 0, y: 0, width: 5, height: 5 }] });
  const square = (): Rgba => blank(20, 20, WHITE);
  // 5 CSS px at ratio 2 are 10 device px.
  const both = comparisonInputs(entry, 2, CALIBRATED, square(), square());
  expect([alphaAt(both.reference, 9, 9), alphaAt(both.app, 9, 9)]).toEqual([0, 0]);
  expect([alphaAt(both.reference, 10, 10), alphaAt(both.app, 10, 10)]).toEqual([255, 255]);
  const screenshot = comparisonInputs(entry, 2, FIXED, square(), square());
  expect([alphaAt(screenshot.reference, 9, 9), alphaAt(screenshot.app, 9, 9)]).toEqual([255, 0]);
});

test("a difference inside an excluded rectangle is not counted", () => {
  const glyph = (colour: readonly [number, number, number, number]): Rgba => {
    const image = blank(20, 20, WHITE);
    for (let y = 2; y < 6; y++)
      for (let x = 2; x < 6; x++) image.data.set(colour, (y * 20 + x) * 4);
    return image;
  };
  const plain = decodeEntry(ENTRY);
  const excluded = decodeEntry({ ...ENTRY, exclude: [{ x: 2, y: 2, width: 4, height: 4 }] });
  const measure = (entry: FidelityEntry) => {
    const inputs = comparisonInputs(entry, 1, CALIBRATED, glyph(WHITE), glyph([0, 0, 0, 255]));
    return compare(inputs.reference, inputs.app, inputs.options).metrics.differing;
  };
  expect([measure(plain), measure(excluded)]).toEqual([16, 0]);
});

test("the background is the entry's, else the map's base colour, else a screenshot's border", () => {
  const image = blank(10, 10, [10, 20, 30, 255]);
  const own = decodeEntry({ ...ENTRY, background: [1, 2, 3] });
  expect(comparisonInputs(own, 1, FIXED, image, image).options.background).toEqual([1, 2, 3]);
  const plain = decodeEntry(ENTRY);
  expect(comparisonInputs(plain, 1, CALIBRATED, image, image).options.background).toEqual([
    138, 115, 80,
  ]);
  expect(comparisonInputs(plain, 1, FIXED, image, image).options).toMatchObject({
    background: [10, 20, 30],
    opaque: true,
  });
});

test("targetCrop cuts the app's capture in CSS px scaled by the ratio", () => {
  const capture = blank(60, 60);
  capture.data.set([255, 0, 0, 255], (24 * 60 + 24) * 4);
  const entry = decodeEntry({ ...ENTRY, targetCrop: { x: 12, y: 12, width: 10, height: 10 } });
  const { app } = comparisonInputs(entry, 2, CALIBRATED, blank(20, 20), capture);
  expect([app.width, app.height, Array.from(app.data.subarray(0, 4))]).toEqual([
    20,
    20,
    [255, 0, 0, 255],
  ]);
});

test("a box at a fractional CSS position is cut from its capture where Chromium paints it", () => {
  // Playwright clips to whole CSS px (419, 5893); Chromium paints the box's canvas from CSS px 420 and 5894
  const rect = { x: 419.6875, y: 5893.796875, width: 106.5, height: 115.5 };
  expect(boxInCapture(rect, 2)).toEqual({ x: 2, y: 2, width: 212, height: 230 });
  expect(boxInCapture(rect, 1)).toEqual({ x: 1, y: 1, width: 106, height: 115 });
  // measured on /design: the pin's canvas lies 36 device px inside the capture at ratio 3, not 35
  const pin = { x: 421.1875, y: 6168.296875, width: 107, height: 116 };
  expect(boxInCapture(pin, 3)).toEqual({ x: 0, y: 0, width: 321, height: 348 });
  expect(boxInCapture({ x: 59, y: 30, width: 10, height: 10 }, 3)).toEqual({
    x: 0,
    y: 0,
    width: 30,
    height: 30,
  });
});

const result = (id: string, group: string, ratio: 1 | 2 | 3, status: Result["status"]): Result => ({
  id,
  group,
  ratio,
  status,
  failures: status === "outside" ? ["share 9.00 % > 2.00 %"] : [],
  ...(status === "failed"
    ? {}
    : { metrics: { offset: [0, 0], inked: 10, differing: 1, share: 0.1, ssim: 0.9 } }),
  ...(status === "open" ? { open: "the drop shadow" } : {}),
});
const RESULTS: ReadonlyArray<Result> = [
  result("a", "app pins map", 1, "within"),
  result("b", "app pins map", 1, "outside"),
  result("c", "app pins map", 1, "open"),
  result("a", "app pins map", 2, "within"),
  result("d", "app screens", 2, "failed"),
];

test("results are counted per group and ratio, in the console and in the tables", () => {
  expect(summaryLines(RESULTS)).toEqual([
    "app pins map @1: within 1 of 3, open 1",
    "app pins map @2: within 1 of 1, open 0",
    "app screens @2: within 0 of 1, open 0",
  ]);
  const markdown = resultsMarkdown({
    date: "2026-12-09",
    results: RESULTS,
    exemptions: [
      { box: "pins/badge/rest", section: "12", reason: "the atlas's own cluster badge" },
    ],
    notCompared: [{ name: "symbols/new/rest", ratio: 3 }],
    unknownExemptions: ["pins/gone/rest"],
  });
  expect(markdown).toContain("| app pins map | 1/3, open 1 | 1/1 | — |");
  expect(markdown).toContain("| app screens | — | 0/1 | — |");
  expect(markdown).toContain("| c | 1 | open | 10.00 % | 0.9000 | 0, 0 | the drop shadow |");
  expect(markdown).toContain("## Exempt, not compared");
  expect(markdown).toContain("| pins/badge/rest | 12 | the atlas's own cluster badge |");
  expect(markdown).toContain("- pins/gone/rest");
  expect(markdown).toContain("- symbols/new/rest @3");
});

test("an exempt box is covered, and a box with neither an entry nor an exemption is not", () => {
  const manifest = Schema.decodeUnknownSync(FidelityManifest)({
    version: 1,
    entries: [ENTRY],
    exemptions: [{ box: "pins/badge/rest", section: "12", reason: "own" }],
  });
  const names = [
    "pins/label/rest",
    "pins/badge/rest",
    "frames/frameKey/rest",
    "world/novigrad/hover",
    "button/text/rest",
  ];
  expect(uncovered(manifest, names, 1)).toEqual([
    { name: "frames/frameKey/rest", ratio: 1 },
    { name: "world/novigrad/hover", ratio: 1 },
  ]);
});
