import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cdp } from "vitest/browser";
import { renderHook } from "vitest-browser-react";
import { RegionId } from "../../src/data/schema.ts";
import { pinArtAtom, usePinArt, type PinArtSet } from "../../src/map/pin-art.ts";
import { MAP_SCALE } from "../../src/map/pin-symbols.ts";
import { PIXEL, manifestOf, requestedUrls, serve } from "../browser.ts";
import { featureJson as pin } from "../builders.ts";
import { CATALOG_FILES, FULL_REQUEST, LOOT_REQUEST } from "../agent/fixture.ts";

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

// Every set waits on several fetches and picture decodes, 0.1 s a set alone, which a loaded test
// run stretches past the poll's default second and, over a test's three sets, the default 5 s.
const DECODED = { timeout: 10_000 };
vi.setConfig({ testTimeout: 30_000 });

const registry = AtomRegistry.make();
afterEach(() => {
  vi.restoreAllMocks();
  registry.reset();
});

const loaded = async (ratio: number): Promise<PinArtSet | undefined> => {
  const atom = pinArtAtom(REGION, ratio);
  registry.mount(atom);
  await expect.poll(() => AsyncResult.isSuccess(registry.get(atom)), DECODED).toBe(true);
  return AsyncResult.getOrThrow(registry.get(atom));
};

test("a live art atom survives collections between visits to its region", async () => {
  serve(FILES);
  const requested = answerImages(() => false);
  const art = await loaded(1);
  const first = pinArtAtom(REGION, 1);
  for (let i = 0; i < 3; i++) {
    await cdp().send("HeapProfiler.collectGarbage");
    expect(pinArtAtom(REGION, 1.5)).toBe(first);
    expect(AsyncResult.getOrThrow(registry.get(pinArtAtom(REGION, 1.5)))).toBe(art);
  }
  expect(requested).toHaveLength(3);
  expect(pinArtAtom(REGION, 2)).not.toBe(first);
});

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

test("container, herb and merchant map pictures decode before any full loot request", async () => {
  const requested = serve({
    ...CATALOG_FILES,
    "/atlas.json": { ...(CATALOG_FILES["/atlas.json"] as object), pinSymbols: PINS },
    [`/${PINS}`]: {
      source: SOURCE,
      spriteClass: "test",
      symbols: ["Container", "Herb", "Blacksmith", "Rift"].map((id) => ({
        id,
        viewBox: [-100, -100, 200, 200],
        map: picture(`${id}-map`),
        legend: picture(`${id}-legend`),
      })),
    },
  });
  answerImages(() => false);
  const art = await loaded(1);
  expect([...(art?.images.keys() ?? [])].toSorted()).toEqual(["Blacksmith", "Container", "Herb"]);
  expect(requestedUrls(requested)).not.toContain(FULL_REQUEST);
  expect(requestedUrls(requested)).not.toContain(LOOT_REQUEST);
});

test("a ratio change gives a set of that ratio's files, and one that picks the same files loads nothing", async () => {
  serve(FILES);
  const requested = answerImages(() => false);
  const first = await loaded(1);
  expect(await loaded(1.1)).toBe(first);
  await loaded(3);
  expect(requested.filter((url) => url.includes("RoadSign"))).toEqual([
    "/data/pins/RoadSign-map-1.0000000000000000.svg",
    "/data/pins/RoadSign-map-3.0000000000000000.svg",
  ]);
});

test("while a ratio change's new files load, the pins keep the old set", async () => {
  serve(FILES);
  let release = (): void => undefined;
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = answerImages(() => false);
  const wrapper = (props: { readonly children?: ReactNode }) => (
    <RegistryContext.Provider value={registry}>{props.children}</RegistryContext.Provider>
  );
  const { result, rerender } = await renderHook((ratio?: number) => usePinArt(REGION, ratio ?? 1), {
    initialProps: 1,
    wrapper,
  });
  await expect.poll(() => result.current, DECODED).toBeDefined();
  const first = result.current;
  // From here on, every picture finishes decoding only once released.
  vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(until);
  await rerender(2);
  await expect
    .poll(() => requested, DECODED)
    .toContain("/data/pins/RoadSign-map-2.0000000000000000.svg");
  expect(result.current).toBe(first);
  release();
  await expect.poll(() => result.current, DECODED).not.toBe(first);
  expect(result.current?.images.get("RoadSign")).not.toBe(first?.images.get("RoadSign"));
});

test("a glow picture that fails to load leaves out the glow and keeps the pins' pictures", async () => {
  serve(FILES);
  answerImages((url) => url.includes("pinGlow"));
  const art = await loaded(1);
  expect(art?.glow).toBeUndefined();
  expect([...(art?.images.keys() ?? [])].toSorted()).toEqual(["Harbor", "RoadSign"]);
});
