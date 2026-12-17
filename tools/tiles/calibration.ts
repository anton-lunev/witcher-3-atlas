import { Array as Arr, Order } from "effect";
import type { LayerKind } from "../../src/data/schema.ts";
import type { LayerGrid } from "../../src/map/layer-pixel.ts";
import type { MapSettings } from "../extract/map-settings.ts";
import artworkOffsetsJson from "./artwork-offsets.json" with { type: "json" };

/** A tile file of the game: its layer, its level and its grid cell with Y counted from the south. */
export interface GameTile {
  readonly kind: LayerKind;
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly path: string;
}

/** A tile of a published layer: its index into `resolutions`, its cell with `y` counted from the north, and the game file. */
export interface PlannedTile {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly path: string;
}

/** One published layer: its grid and the game tiles it publishes. */
export interface LayerPlan extends LayerGrid {
  readonly kind: LayerKind;
  readonly tileSize: number;
  /** Sorted by z, then x, then y. */
  readonly tiles: ReadonlyArray<PlannedTile>;
  /**
   * Tiles of a level the layer may publish whose cell is outside that level's
   * grid, counted also when the level is left out for having no tile inside.
   */
  readonly outsideGrid: number;
  /**
   * Tiles of a level the layer never publishes: on the painted map a level
   * other than 0 outside `minLod` to `maxLod`, on the minimap any level but 0.
   */
  readonly outsideLods: number;
}

/** Map units per world edge: the unit of the settings' visibility rectangle. */
const MAP_UNITS = 2048;

// A painted tile `maps/<world>/level<L>/tile<X>x<Y>.jpg` or a minimap tile
// `minimaps/<world>/tile<X>x<Y>.jpg`, under `gameplay/gui_new/` at the start of
// the path or after a `/`.
const TILE_PATH =
  /(?:^|\/)gameplay\/gui_new\/(?:maps\/([^/]+)\/level(\d+)|minimaps\/([^/]+))\/tile(-?\d+)x(-?\d+)\.jpg$/;

/** The tile that `path` names for the world `gameWorld`; `undefined` for any other path or world. */
export function parseTilePath(path: string, gameWorld: string): GameTile | undefined {
  const match = TILE_PATH.exec(path);
  if (match === null) {
    return undefined;
  }
  const [, mapWorld, level, minimapWorld, x, y] = match;
  if ((mapWorld ?? minimapWorld) !== gameWorld) {
    return undefined;
  }
  return {
    kind: mapWorld === undefined ? "outdoor" : "regional",
    level: Number(level ?? 0),
    x: Number(x),
    y: Number(y),
    path,
  };
}

const byCell: Order.Order<PlannedTile> = Order.combineAll([
  Order.mapInput(Order.Number, (tile: PlannedTile) => tile.z),
  Order.mapInput(Order.Number, (tile: PlannedTile) => tile.x),
  Order.mapInput(Order.Number, (tile: PlannedTile) => tile.y),
]);

/** The north-west corner of the world square. */
function originOf(settings: MapSettings): { readonly x: number; readonly y: number } {
  return { x: -settings.worldSize / 2, y: settings.worldSize / 2 };
}

/** True when the cell of `tile` is in a grid of `size` × `size` cells numbered from 0. */
function inGrid(tile: GameTile, size: number): boolean {
  return tile.x >= 0 && tile.x < size && tile.y >= 0 && tile.y < size;
}

/**
 * The tiles of `kind` in three groups. `gridSize` gives the cells per edge of
 * a level the layer may publish and `undefined` for any other level, whose
 * tiles count in `outsideLods`. A tile whose cell is outside its level's grid
 * counts in `outsideGrid`. The others are kept, with `y` counted from the north.
 */
function partitionTiles(
  tiles: ReadonlyArray<GameTile>,
  kind: LayerKind,
  gridSize: (level: number) => number | undefined,
): {
  readonly inside: ReadonlyArray<Omit<GameTile, "kind">>;
  readonly outsideGrid: number;
  readonly outsideLods: number;
} {
  const inside: Array<Omit<GameTile, "kind">> = [];
  let outsideGrid = 0;
  let outsideLods = 0;
  for (const tile of tiles) {
    if (tile.kind !== kind) {
      continue;
    }
    const size = gridSize(tile.level);
    if (size === undefined) {
      outsideLods++;
    } else if (!inGrid(tile, size)) {
      outsideGrid++;
    } else {
      inside.push({ level: tile.level, x: tile.x, y: size - 1 - tile.y, path: tile.path });
    }
  }
  return { inside, outsideGrid, outsideLods };
}

/**
 * The painted map: level 0 and the levels from `minLod` to `maxLod` that have
 * a tile inside their grid, in ascending order, `z` being the index in that
 * list. Level `L` is `2^L` × `2^L` tiles of `mapTextureSize` pixels over the
 * world square. Tiles of the outdoor layer are ignored. `undefined` when no
 * tile is published.
 */
export function planRegional(
  settings: MapSettings,
  tiles: ReadonlyArray<GameTile>,
): LayerPlan | undefined {
  const { inside, outsideGrid, outsideLods } = partitionTiles(tiles, "regional", (level) =>
    level === 0 || (level >= settings.minLod && level <= settings.maxLod) ? 2 ** level : undefined,
  );
  const levels = [...new Set(inside.map((tile) => tile.level))].toSorted(Order.Number);
  if (!Arr.isArrayNonEmpty(levels)) {
    return undefined;
  }
  return {
    kind: "regional",
    tileSize: settings.mapTextureSize,
    origin: originOf(settings),
    resolutions: Arr.map(
      levels,
      (level) => settings.worldSize / (settings.mapTextureSize * 2 ** level),
    ),
    tiles: inside
      .map(({ level, x, y, path }) => ({ z: levels.indexOf(level), x, y, path }))
      .toSorted(byCell),
    outsideGrid,
    outsideLods,
  };
}

/**
 * The minimap: `tileCount` × `tileCount` tiles of `minimapTextureSize` pixels
 * over the world square, all at the last level `K`, the smallest number for
 * which every tile has the same `(x >> K, y >> K)`. Each of the `K` coarser
 * levels has twice the metres per pixel of the next; their tiles are built
 * later and are not in `tiles`. Tiles of the regional layer are ignored, and a
 * tile of a level other than 0 counts in `outsideLods`. `undefined` when no
 * tile is inside the grid.
 */
export function planOutdoor(
  settings: MapSettings,
  tiles: ReadonlyArray<GameTile>,
): LayerPlan | undefined {
  const count = settings.tileCount;
  const { inside, outsideGrid, outsideLods } = partitionTiles(tiles, "outdoor", (level) =>
    level === 0 ? count : undefined,
  );
  const [first] = inside;
  if (first === undefined) {
    return undefined;
  }
  let last = 0;
  while (
    inside.some((tile) => tile.x >> last !== first.x >> last || tile.y >> last !== first.y >> last)
  ) {
    last++;
  }
  const finest = settings.worldSize / count / settings.minimapTextureSize;
  return {
    kind: "outdoor",
    tileSize: settings.minimapTextureSize,
    origin: originOf(settings),
    resolutions: Arr.makeBy(last + 1, (z) => finest * 2 ** (last - z)),
    tiles: inside.map(({ x, y, path }) => ({ z: last, x, y, path })).toSorted(byCell),
    outsideGrid,
    outsideLods,
  };
}

/**
 * `plan` without the levels whose every tile `isBlank` finds blank, the finer
 * levels moved up into their place, and the number of tiles left out. A level
 * without a tile of its own, which the minimap builds by halving, is kept.
 * `plan` itself when no level is blank, `undefined` when every tile is.
 */
export function withoutBlankLevels(
  plan: LayerPlan,
  isBlank: (path: string) => boolean,
): { readonly plan: LayerPlan | undefined; readonly blankTiles: number } {
  const blank = plan.resolutions.map((_, z) => {
    const tiles = plan.tiles.filter((tile) => tile.z === z);
    return tiles.length > 0 && tiles.every((tile) => isBlank(tile.path));
  });
  if (!blank.includes(true)) {
    return { plan, blankTiles: 0 };
  }
  const moveUp = (z: number): number => blank.slice(0, z).filter(Boolean).length;
  const tiles = plan.tiles
    .filter((tile) => !blank[tile.z])
    .map((tile) => ({ ...tile, z: tile.z - moveUp(tile.z) }));
  const resolutions = plan.resolutions.filter((_, z) => !blank[z]);
  const blankTiles = plan.tiles.length - tiles.length;
  return Arr.isArrayNonEmpty(resolutions) && tiles.length > 0
    ? { plan: { ...plan, resolutions, tiles }, blankTiles }
    : { plan: undefined, blankTiles };
}

/**
 * `plan` with a level at twice the metres per pixel of its second level when
 * its first is coarser than that, the finer levels moved down. The level has
 * no tile of its own: `buildTileLayer` builds it by halving the level below.
 * A screen then finds a level within 2× of its own pixels where the game
 * jumps 4× (Velen-Novigrad 8.42 to 2.11 m/px; docs/performance.md, Tiles).
 * `plan` itself otherwise.
 */
export function withScreenLevel(plan: LayerPlan): LayerPlan {
  const [first, second, ...finer] = plan.resolutions;
  if (second === undefined || first <= 2 * second * LEVEL_ROUNDING) {
    return plan;
  }
  return {
    ...plan,
    resolutions: [first, 2 * second, second, ...finer],
    tiles: plan.tiles.map((tile) => (tile.z === 0 ? tile : { ...tile, z: tile.z + 1 })),
  };
}

// Two levels within a rounding error of twice apart are twice apart.
const LEVEL_ROUNDING = 1 + 1e-9;

/** The visibility rectangle of `settings` in metres, clamped to the world square. */
export function boundsOf(settings: MapSettings): {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
} {
  const half = settings.worldSize / 2;
  const metresPerUnit = settings.worldSize / MAP_UNITS;
  const metres = (units: number): number => Math.min(half, Math.max(-half, units * metresPerUnit));
  const { minX, minY, maxX, maxY } = settings.visible;
  return { minX: metres(minX), minY: metres(minY), maxX: metres(maxX), maxY: metres(maxY) };
}

/** Metres east and north by which a layer's artwork stands off the world. */
export interface ArtworkOffset {
  readonly east: number;
  readonly north: number;
}

/** Per region, the offsets of its layers; the regions not named have none. */
export type ArtworkOffsets = Readonly<Record<string, Partial<Record<LayerKind, ArtworkOffset>>>>;

// Written by `tools/plan-alignment/report.ts --offsets` from the roofs of the buildings; docs/data-sources.md, Map calibration, Artwork against buildings.
const ARTWORK_OFFSETS: ArtworkOffsets = artworkOffsetsJson;

/** The offset of the artwork of the layer `kind` of the region `region`; none for most. */
export const artworkOffsetOf = (region: string, kind: LayerKind): ArtworkOffset | undefined =>
  ARTWORK_OFFSETS[region]?.[kind];

/** `plan` with its origin moved against `offset`, so that its artwork lands on the world. */
export function onWorld(plan: LayerPlan, offset: ArtworkOffset | undefined): LayerPlan {
  return offset === undefined
    ? plan
    : { ...plan, origin: { x: plan.origin.x - offset.east, y: plan.origin.y - offset.north } };
}
