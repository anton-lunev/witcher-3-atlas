import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { afterEach, expect, test, vi } from "vitest";
import { RegionId } from "../../src/data/schema.ts";
import { pinArtAtom, type PinArtSet } from "../../src/map/pin-art.ts";
import { MAP_SCALE } from "../../src/map/pin-symbols.ts";
import { PIXEL, manifestOf, serve } from "../browser.ts";
import { featureJson as pin } from "../builders.ts";

const REGION = Schema.decodeSync(RegionId)("fixture-land");
const MANIFEST = "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const PINS = "data/pin-symbols.1111111111111111.json";
const UI = "data/ui-elements.2222222222222222.json";
const SOURCE = { bundle: "test", depotPath: "test", recordIndex: 0, contentHash: "test" };

// One file per ratio, so the file loaded names the ratio it was chosen for.
const picture = (name: string) => ({
  files: [1, 2, 3].map((ratio) => `data/pins/${name}-${ratio}.0000000000000000.svg`),
  width: 40,
  height: 44,
  anchor: [19, 20],
});
const FILES = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: MANIFEST, nameStringIds: [] }],
    locales: [],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
    pinSymbols: PINS,
    uiElements: UI,
  },
  [`/${MANIFEST}`]: manifestOf("fixture-land", []),
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [pin("a", "RoadSign", 0, 0), pin("b", "Harbor", 10, 0), pin("c", "RoadSign", 20, 0)],
  },
  [`/${PINS}`]: {
    source: SOURCE,
    spriteClass: "test",
    symbols: ["Harbor", "Rift", "RoadSign"].map((id) => ({
      id,
      viewBox: [-100, -100, 200, 200],
      map: picture(`${id}-map`),
      legend: picture(`${id}-legend`),
    })),
  },
  [`/${UI}`]: {
    sources: [SOURCE],
    frames: [],
    symbols: [],
    bitmaps: [],
    glow: { ...picture("pinGlow"), width: Math.ceil(20 * MAP_SCALE) },
  },
};

// Answers each picture with a decodable pixel, or with a body that fails to decode.
const answerImages = (fails: (url: string) => boolean): Array<string> => {
  const requested: Array<string> = [];
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    value: string,
  ) {
    requested.push(value);
    src.set!.call(this, fails(value) ? "data:image/png;base64,AAAA" : PIXEL);
  });
  return requested;
};

const registry = AtomRegistry.make();
afterEach(() => {
  vi.restoreAllMocks();
  registry.reset();
});

const loaded = async (ratio: number): Promise<PinArtSet | undefined> => {
  const atom = pinArtAtom(REGION, ratio);
  registry.mount(atom);
  await expect.poll(() => AsyncResult.isSuccess(registry.get(atom))).toBe(true);
  return AsyncResult.getOrThrow(registry.get(atom));
};

test("only the pictures of the region's pin types are decoded, at the ratio asked for", async () => {
  serve(FILES);
  const requested = answerImages(() => false);
  const art = await loaded(2);
  expect([...(art?.symbols.keys() ?? [])]).toEqual(["Harbor", "Rift", "RoadSign"]);
  expect([...(art?.images.keys() ?? [])].toSorted()).toEqual(["Harbor", "RoadSign"]);
  expect(requested.toSorted()).toEqual([
    "/data/pins/Harbor-map-2.0000000000000000.svg",
    "/data/pins/RoadSign-map-2.0000000000000000.svg",
    "/data/pins/pinGlow-2.0000000000000000.svg",
  ]);
  expect(art?.glow?.image.complete).toBe(true);
});

test("a ratio change gives a set of that ratio's files", async () => {
  serve(FILES);
  const requested = answerImages(() => false);
  await loaded(1);
  await loaded(3);
  expect(requested.filter((url) => url.includes("RoadSign"))).toEqual([
    "/data/pins/RoadSign-map-1.0000000000000000.svg",
    "/data/pins/RoadSign-map-3.0000000000000000.svg",
  ]);
});

test("a glow picture that fails to load leaves out the glow and keeps the pins' pictures", async () => {
  serve(FILES);
  answerImages((url) => url.includes("pinGlow"));
  const art = await loaded(1);
  expect(art?.glow).toBeUndefined();
  expect([...(art?.images.keys() ?? [])].toSorted()).toEqual(["Harbor", "RoadSign"]);
});
