import { TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import {
  type FixtureArea,
  type FixtureEntity,
  type Triple,
  writeLayer,
  writeTemplate,
} from "./write-layer.ts";
import type { TextureFixture } from "./write-texture-cache.ts";

/** A one-floor interior of the entity kind: its GUID, picture name and world box. */
export interface FixtureRoom {
  readonly guid: string;
  readonly texture: string;
  readonly box: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
  readonly tags?: ReadonlyArray<string>;
}

const ENTITY_KIND_CLASS = "CR4InteriorAreaEntity";
const TRIGGER_NAME = "InteriorTrigger";
const TRIGGER_GUID = "F0000000-00000000-00000000-000000FF";
const TEMPLATE = "fixtures/buildings/hut_interior.w2ent";
const BUNDLE = "startup.bundle";

/** The unit square in component space. */
const SQUARE: ReadonlyArray<Triple> = [
  [-0.5, -0.5, 0],
  [0.5, -0.5, 0],
  [0.5, 0.5, 0],
  [-0.5, 0.5, 0],
];

/** The rectangle from (`minX`, `minY`) to (`maxX`, `maxY`) at height `z`: south-west, south-east, north-east, north-west. */
const rectangle = (
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  z: number,
): ReadonlyArray<Triple> => [
  [minX, minY, z],
  [maxX, minY, z],
  [maxX, maxY, z],
  [minX, maxY, z],
];

/** `room` as a `CR4InteriorAreaEntity` at the centre of its box and at `minZ`, with one `InteriorTrigger` area whose outline is the box. */
export function roomEntity(room: FixtureRoom): FixtureEntity {
  const { minX, minY, maxX, maxY, minZ, maxZ } = room.box;
  return {
    className: ENTITY_KIND_CLASS,
    guid: room.guid,
    ...(room.tags === undefined ? {} : { tags: room.tags }),
    transform: { position: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: minZ } },
    texture: room.texture,
    areas: [
      {
        name: TRIGGER_NAME,
        guid: TRIGGER_GUID,
        localPoints: SQUARE,
        worldPoints: rectangle(minX, minY, maxX, maxY, minZ),
        boundingBox: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
      },
    ],
  };
}

/**
 * The interior picture `gameplay/gui_new/interiors/<name>.png`: every pixel
 * `colour` and opaque, but the 4 × 4 block in the top-left corner, which is
 * transparent black. The sides must be multiples of 4 and each channel 0 or
 * 255, as the texture writer requires.
 */
export function flatPicture(
  name: string,
  width: number,
  height: number,
  colour: readonly [number, number, number],
): TextureFixture {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= 4 || y >= 4) {
        rgba.set([...colour, 255], (y * width + x) * 4);
      }
    }
  }
  return {
    path: `gameplay/gui_new/interiors/${name}.png`,
    width,
    height,
    format: TEXTURE_FORMAT_DXT5,
    rgba,
  };
}

/** The hut's one area, in template space: its cooked outline and box must not reach the index. */
const HUT_FLOOR: FixtureArea = {
  name: "hut_floor",
  guid: "E0000000-00000000-00000000-00000001",
  transform: { position: { x: 1, y: 0, z: 0 }, scale: { x: 8, y: 6, z: 1 } },
  localPoints: SQUARE,
  height: 3,
  texture: "fixture_hut",
  worldPoints: rectangle(-3, -3, 5, 3, 0),
  boundingBox: { min: [-3, -3, 0], max: [5, 3, 3] },
};

const yawOf = (yaw: number) => ({ roll: 0, pitch: 0, yaw });

const huts = writeLayer([
  {
    className: "CEntity",
    guid: "A0000000-00000000-00000000-00000001",
    transform: { position: { x: -180, y: -80, z: 10 } },
    template: TEMPLATE,
  },
  {
    className: "CEntity",
    guid: "A0000000-00000000-00000000-00000002",
    transform: { position: { x: -140, y: -80, z: 12 }, rotation: yawOf(90) },
    template: TEMPLATE,
  },
]);

const house = writeLayer([
  {
    className: "CEntity",
    guid: "B0000000-00000000-00000000-00000001",
    tags: ["fixture_house"],
    transform: { position: { x: -100, y: -150, z: 20 }, rotation: yawOf(60) },
    areas: [
      {
        name: "floor_2",
        guid: "E0000000-00000000-00000000-00000003",
        transform: { position: { x: 0, y: 0, z: 3 }, rotation: yawOf(30) },
        texture: "fixture_house_2",
        localPoints: SQUARE,
        worldPoints: rectangle(-104, -154, -96, -146, 23),
        boundingBox: { min: [-104, -154, 23], max: [-96, -146, 26] },
      },
      {
        name: "floor_1",
        guid: "E0000000-00000000-00000000-00000002",
        transform: { rotation: yawOf(30) },
        texture: "fixture_house_1",
        localPoints: SQUARE,
        worldPoints: rectangle(-103, -153, -97, -147, 20),
        boundingBox: { min: [-103, -153, 20], max: [-97, -147, 22.75] },
      },
    ],
  },
]);

const cave = writeLayer([
  {
    className: ENTITY_KIND_CLASS,
    guid: "C0000000-00000000-00000000-00000001",
    tags: ["fixture_cave"],
    transform: {
      position: { x: -80, y: -100, z: -5 },
      rotation: yawOf(90),
      scale: { x: 20, y: 30, z: 5 },
    },
    texture: "fixture_cave",
    areas: [
      {
        name: TRIGGER_NAME,
        guid: TRIGGER_GUID,
        transform: { scale: { x: 2, y: 2, z: 2 } },
        height: 1,
        localPoints: SQUARE,
        worldPoints: [
          [-50, -120, -5],
          [-50, -80, -5],
          [-110, -80, -5],
          [-110, -120, -5],
        ],
        boundingBox: { min: [-110, -120, -5], max: [-50, -80, 5] },
      },
    ],
  },
  roomEntity({
    guid: "D0000000-00000000-00000000-00000001",
    texture: "fixture_missing",
    box: { minX: -190, minY: -190, maxX: -170, maxY: -170, minZ: 0, maxZ: 4 },
  }),
  // Two pieces of one tunnel side by side, around the whetstone: one level of two pictures.
  roomEntity({
    guid: "D0000000-00000000-00000000-00000002",
    texture: "fixture_tunnel_1",
    box: { minX: -32, minY: 22, maxX: -16, maxY: 38, minZ: 0, maxZ: 6 },
  }),
  roomEntity({
    guid: "D0000000-00000000-00000000-00000003",
    texture: "fixture_tunnel_2",
    box: { minX: -16, minY: 22, maxX: 0, maxY: 38, minZ: 0, maxZ: 6 },
  }),
]);

/**
 * Fixture Land's interiors: two huts placed from one template, a house of two
 * floors stored inline, a cave of the entity kind, a tunnel of two such pieces
 * and a room whose picture the texture cache lacks. At 0.125 m per pixel each picture is as large as its floor.
 */
export const interiorsPart: FixturePart = {
  resources: [
    { bundle: BUNDLE, path: TEMPLATE, compression: 1, bytes: writeTemplate([HUT_FLOOR]) },
    { bundle: BUNDLE, path: "levels/fixture_land/town/huts.w2l", compression: 1, bytes: huts },
    { bundle: BUNDLE, path: "levels/fixture_land/town/house.w2l", compression: 1, bytes: house },
    { bundle: BUNDLE, path: "levels/fixture_land/caves/cave.w2l", compression: 1, bytes: cave },
  ],
  textures: [
    flatPicture("fixture_hut", 64, 48, [255, 0, 0]),
    flatPicture("fixture_house_1", 48, 48, [0, 255, 0]),
    flatPicture("fixture_house_2", 64, 64, [0, 0, 255]),
    flatPicture("fixture_cave", 480, 320, [255, 255, 255]),
    flatPicture("fixture_tunnel_1", 128, 128, [255, 255, 0]),
    flatPicture("fixture_tunnel_2", 128, 128, [0, 255, 255]),
  ],
  strings: [],
};
