// Data builders shared by the unit and browser tests. No `node:` imports and no browser globals;
// app-free: it imports nothing but `effect` and the schemas.
import { Schema } from "effect";
import {
  Feature,
  Interior,
  InteriorEntrance,
  InteriorFloor,
  InteriorIndex,
} from "../src/data/schema.ts";

interface PinOptions {
  readonly z?: number;
  readonly expansion?: Feature["expansion"];
  readonly nameStringId?: string;
  readonly floorId?: string;
}

/** A pin of the fixture region, encoded as the features file holds it. */
export const featureJson = (
  tag: string,
  pinType: string,
  x = 0,
  y = 0,
  { z = 0, expansion = "base", nameStringId, floorId }: PinOptions = {},
): typeof Feature.Encoded => ({
  id: `fixture-land/${pinType}/${tag}`,
  sourceTag: tag,
  kind: "pin",
  pinType,
  position: { x, y, z },
  ...(nameStringId === undefined ? {} : { nameStringId }),
  ...(floorId === undefined ? {} : { floorId }),
  expansion,
  source: {
    bundle: "startup.bundle",
    depotPath: "game/hub_pins/fixture_land.w2em",
    recordIndex: 0,
    contentHash: "0123456789abcdef",
  },
});

/** The same pin, decoded. */
export const feature = (...args: Parameters<typeof featureJson>): Feature =>
  Schema.decodeSync(Feature)(featureJson(...args));

/** A footprint: the rectangle's four corners, counter-clockwise from the south-west. */
export const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

/** A floor as the interior index holds it; with `size`, it has a picture of that size named after `name`. */
export const floor = (
  id: string,
  name: string,
  centre: { readonly x: number; readonly y: number },
  yaw: number,
  footprint: (typeof InteriorFloor.Encoded)["footprint"],
  minZ: number,
  maxZ: number,
  size?: readonly [number, number],
): typeof InteriorFloor.Encoded => ({
  id,
  name,
  centre,
  yaw,
  metresPerPixel: 0.125,
  footprint,
  minZ,
  maxZ,
  ...(size === undefined
    ? {}
    : { image: { path: `floors-0/${name}.webp`, width: size[0], height: size[1] } }),
});

/** An entrance link of the entrance pin `tag`, at the origin unless `position` is given. */
export const entrance = (
  tag: string,
  floorId: string,
  link: "inside" | "nearest",
  distance: number,
  position = { x: 0, y: 0, z: 0 },
): typeof InteriorEntrance.Encoded => ({
  featureId: `fixture-land/Entrance/${tag}`,
  floorId,
  position,
  link,
  distance,
});

/** A component-kind interior of the fixture region. */
export const interior = (
  id: string,
  floors: ReadonlyArray<typeof InteriorFloor.Encoded>,
  entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = [],
  position = { x: 0, y: 0, z: 0 },
): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position,
  expansion: "base",
  floors,
  entrances,
  source: {
    bundle: "startup.bundle",
    depotPath: "levels/fixture_land/a.w2l",
    recordIndex: 1,
    contentHash: "0123456789abcdef",
  },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
});

/** An entity-kind interior: one separately triggered piece of a cave, in the layer `layer`. */
export const cavePiece = (
  id: string,
  piece: typeof InteriorFloor.Encoded,
  entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = [],
  layer = "levels/fixture_land/caves.w2l",
): typeof Interior.Encoded => ({
  ...interior(id, [piece], entrances),
  kind: "entity",
  source: { ...interior(id, []).source, depotPath: layer },
  evidence: { placement: "entity-position", footprint: "stored", entrances: "position" },
});

/** The fixture region's interior index, decoded. */
export const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex =>
  Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors });

export const FIXTURE_INTERIORS = [
  interior(
    "cave",
    [
      floor(
        "cave.t",
        "fixture_cave",
        { x: -80, y: -100 },
        0,
        rect(-110, -120, -50, -80),
        -5,
        5,
        [480, 320],
      ),
    ],
    [
      entrance("fixture_cave_back", "cave.t", "nearest", 10, { x: -80, y: -74, z: 13 }),
      entrance("fixture_cave_mouth", "cave.t", "inside", 0, { x: -108, y: -100, z: 0 }),
    ],
  ),
  interior(
    "house",
    [
      floor(
        "house.1",
        "fixture_house_1",
        { x: -100, y: -150 },
        90,
        rect(-103, -153, -97, -147),
        20,
        22.75,
        [48, 48],
      ),
      floor(
        "house.2",
        "fixture_house_2",
        { x: -100, y: -150 },
        90,
        rect(-104, -154, -96, -146),
        23,
        26,
        [64, 64],
      ),
    ],
    [entrance("fixture_house_door", "house.1", "inside", 0, { x: -100, y: -152, z: 21 })],
  ),
  interior(
    "lost",
    [
      floor(
        "lost.t",
        "fixture_missing",
        { x: -180, y: -180 },
        0,
        rect(-190, -190, -170, -170),
        0,
        4,
      ),
    ],
    [],
  ),
];

/** Interiors with floors the game has no picture of: one beside a mapped floor, one with none. */
export const PICTURELESS_INTERIORS = [
  interior("attic", [
    floor(
      "attic.1",
      "fixture_attic",
      { x: 150, y: 150 },
      0,
      rect(140, 140, 160, 160),
      0,
      3,
      [160, 160],
    ),
    floor("attic.2", "fixture_attic_top", { x: 150, y: 150 }, 0, rect(140, 140, 160, 160), 3.5, 6),
  ]),
  interior("vault", [
    floor("vault.1", "fixture_vault", { x: 150, y: 200 }, 0, rect(140, 190, 160, 210), 0, 3),
    floor("vault.2", "fixture_vault_low", { x: 150, y: 200 }, 0, rect(140, 190, 160, 210), -4, -1),
  ]),
];
