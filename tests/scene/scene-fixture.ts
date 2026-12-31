// A 3D pack of the fixture region for the browser tests, written as the packer writes one.
import type { SceneManifest } from "../../src/data/scene-schema.ts";
import { type Section, writeContainer } from "../../tools/scene/container.ts";
import { FILES } from "../agent/fixture.ts";
import { FIXTURE_INTERIORS, cavePiece } from "../builders.ts";
import { layerOf, manifestOf, requestedUrls, serve, urlOf } from "../browser.ts";

const SCENE = "scenes/fixture-land/scene.0123456789abcdef.json";
const FOLDER = "/scenes/fixture-land/";
const CELLS = 8;

const image = async (size: number): Promise<Uint8Array> => {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#6a7a4a";
  context.fillRect(0, 0, size, size);
  return (await canvas.convertToBlob({ type: "image/webp" })).bytes();
};

const manifest: typeof SceneManifest.Encoded = {
  version: 1,
  region: "fixture-land",
  world: { minX: -256, minY: -256, size: 512 },
  relief: { min: 0, max: 10 },
  overview: {
    file: "overview.bin",
    cells: CELLS,
    heightMin: 0,
    heightStep: 0.1,
    roads: 8,
    cover: 8,
  },
  patches: { split: 4, step: 0.01 },
  water: { level: -5 },
  ground: "ground.webp",
  surfaces: "surfaces.webp",
  materials: {
    roof: { size: 8, count: 1, files: ["sheet.bin"] },
    facade: { size: 8, count: 1, files: ["sheet.bin"] },
    prop: { size: 8, count: 1, files: ["sheet.bin"] },
    roofTint: [1, 1, 1],
  },
  libraries: [{ file: "models.bin", first: 0, count: 1 }],
  chunks: [{ id: "0-0", cells: [0, 0, CELLS, CELLS], file: "chunk.bin", libraries: [0] }],
};

const container = (sections: Record<string, Section>) => writeContainer(sections);

const packFiles = async (): Promise<Readonly<Record<string, Uint8Array>>> => ({
  "overview.bin": container({
    heights: { type: "u16", data: new Uint16Array((CELLS + 1) ** 2) },
    roads: { type: "u8", data: new Uint8Array(64) },
    cover: { type: "u8", data: new Uint8Array(64) },
  }),
  "sheet.bin": container({ 0: { type: "u8", data: await image(8) } }),
  "models.bin": container({
    models: { type: "u32", data: Uint32Array.of(0, 3, 3) },
    vertices: {
      type: "i16",
      data: Int16Array.from([0, 100, -100, 0, 0, 0, 0, 0, 300, ...Array<number>(9).fill(0)]),
    },
    indices: { type: "u16", data: Uint16Array.of(0, 1, 1) },
  }),
  "chunk.bin": container({
    groups: { type: "u32", data: Uint32Array.of(0, 1) },
    placements: {
      type: "i32",
      data: Int32Array.of(10_000, 0, 0, 0, 10_000, 0, 0, 0, 10_000, 0, 0, 0),
    },
  }),
  "ground.webp": await image(8),
  "surfaces.webp": await image(8),
});

/** The fixture region's files with a 3D pack listed; `missing` names pack files that answer 404. */
export const serveScene = async (missing: ReadonlyArray<string> = []) => {
  const pack = await packFiles();
  const entry = FILES["/atlas.json"] as { readonly regions: ReadonlyArray<object> };
  const world = FILES["/data/world-view.ffffffffffffffff.json"] as {
    readonly hubs: ReadonlyArray<object>;
  };
  const spy = serve({
    ...FILES,
    "/data/world-view.ffffffffffffffff.json": {
      ...world,
      hubs: [
        ...world.hubs,
        {
          ...world.hubs[0],
          hub: "other_land",
          region: "other-land",
          nameStringId: "9000001",
          camera: { x: 20, y: 10, res: 4 },
        },
      ],
    },
    "/data/regions/fixture-land/interiors.9999999999999999.json": {
      region: "fixture-land",
      interiors: FIXTURE_INTERIORS.map((item) =>
        item.id === "cave" ? cavePiece(item.id, item.floors[0]!, item.entrances) : item,
      ),
    },
    "/atlas.json": {
      ...entry,
      regions: [
        ...entry.regions.map((region) => ({ ...region, scene: SCENE })),
        {
          id: "other-land",
          manifest: "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json",
          nameStringIds: ["9000001"],
          scene: SCENE,
        },
      ],
    },
    "/data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("other-land", [
      layerOf("regional"),
    ]),
    "/data/regions/other-land/features.0000000000000000.json": {
      region: "other-land",
      features: [],
    },
    [`/${SCENE}`]: manifest,
  });
  const answer = spy.getMockImplementation()!;
  spy.mockImplementation(async (input, init) => {
    const { pathname } = new URL(urlOf(input), location.href);
    const name = pathname.startsWith(FOLDER) ? pathname.slice(FOLDER.length) : "";
    const bytes = missing.includes(name) ? undefined : pack[name];
    return bytes === undefined
      ? answer(input, init)
      : new Response(Uint8Array.from(bytes), { status: 200 });
  });
  return { sceneRequests: () => requestedUrls(spy).filter((url) => url.includes("/scenes/")) };
};
