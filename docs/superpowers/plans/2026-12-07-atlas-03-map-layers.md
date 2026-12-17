# Atlas Map Layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/velen-novigrad` shows the painted regional map and the outdoor minimap of Velen and Novigrad as two switchable layers of one map, and a point on the ground stays under the same screen pixel when the layer changes.

**Architecture:** The extractor gains a tile stage: it reads each region's map settings from the game's own table, computes both layers' grids from the game's own formula (nothing is fitted), and writes WebP tiles in a content-hashed directory with the grid recorded in the region manifest. The app loads manifests through one Effect service, turns a manifest layer into an OpenLayers tile grid in a projection whose units are world metres, and keeps the camera and the chosen layer in the URL's search params.

**Tech Stack:** `sharp` 0.35.6 (WebP encoding only), OpenLayers `ol` 10.11.0, `@effect/atom-react` 4.2.1 and `@effect/platform-browser` 4.2.1, TanStack Router 1.171.0, Vitest 5.1.2 Browser Mode, Playwright 1.65.2.

**Spec:** [Atlas roadmap](2026-12-07-atlas.md), Task 2, with its Data contract. The grid formulas, the parameters of every region and the Velen control points are in [data sources](../../data-sources.md), section Map calibration. This plan starts after [Plan 02](2026-12-07-atlas-02-data-export.md) is merged.

## Global Constraints

- Everything in the Global Constraints of Plans 01 and 02 applies: the strict compiler options, `.ts` extensions on relative imports, oxlint and oxfmt only, no `useMemo`, `useCallback` or `React.memo`, every visible string from the i18next catalog, a read-only game root, forward-slash paths, deterministic output.
- Exception to Plan 02's "only asynchronous function" rule: `buildTileLayer` and `buildRegionTiles` return promises, because sharp encodes asynchronously. Readers stay synchronous.
- `pnpm check` must pass before every commit: the type check fails on Effect suggestions, and lint fails on warnings. Decode a statically typed value with `Schema.decodeSync` and an `unknown` or deliberately invalid one with `Schema.decodeUnknownSync`, whatever a code block here shows. No `as` assertion other than `as const`, in tests too. A branded number or string is produced by decoding (for example `Schema.decodeSync(WorldMetres)(n)`), never by a cast.
- Lint: `react/jsx-no-literals` flags literal JSX children; the local rule `atlas/no-literal-user-text` flags literal text in `aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, `alt`, `title`, `placeholder` and `label`. Literals in `className`, `role`, `type`, `name`, `to` and the like are allowed. Both rules are off under `tests/` and `e2e/`.
- Exact versions: `sharp@0.35.6`, `ol@10.11.0`, `@effect/atom-react@4.2.1`, `@effect/platform-browser@4.2.1`.
- A published layer is one grid: origin at the north-west corner of the world square, `(−W/2, W/2)`; tile `x` counts from the west and tile `y` from the north; `resolutions` are metres per pixel, coarsest first; `z` is an index into `resolutions`. `LayerPixels` are pixels at the layer's finest resolution, measured from the origin, `x` east and `y` south.
- The game's tile files count `Y` from the south. Only `tools/tiles/calibration.ts` knows that.
- A source tile keeps its own pixel size and its own grid cell. Tiles are never re-cut.
- World coordinates are the map's coordinates. The OpenLayers projection has units of metres, X east, Y north; a world point (x, y) is the OpenLayers coordinate `[x, y]`.
- Until roadmap Task 5 only the regions in `ExtractOptions.detailRegions` get tiles (`velen-novigrad` for the real game, `fixture-land` for the fixtures).
- Unit and browser tests never read `public/`. A unit test that needs extractor output builds the fixture game with `fixtureGame()` and calls `runExtract` into `emptyDir()`. Test files import `readJson`, `fixtureGame`, `emptyDir`, `tempDir`, `filesOf` and the other shared helpers from `tests/extraction/helpers.ts`, never define their own copy and never call `mkdtempSync`; the helpers remove their folders when the test file ends. A browser test builds its manifest values inline and stubs `fetch`.
- Test files: `tests/tiles/*.test.ts` and `tests/map/*.test.ts` in the `unit` project; `tests/**/*.browser.test.tsx` in the `browser` project. Checks against the installed game run only when `ATLAS_GAME_ROOT` is set.
- Every `getByText` in a browser test is given the element's whole text: in Browser Mode 5.1.2 a partial text does not match.

## Review Focus

1. A shared link whose camera is outside the region, or whose zoom is beyond the limits, must open on the region, not on empty space. Pinned in Task 7 (`a camera outside the region is clamped`).
2. A shared link that asks for a layer the region does not have must show the layer it does have, not a blank map. Pinned in Task 6 (`effectiveLayer`) and Task 7 (`a region with one layer ignores a request for the other`).
3. A tile outside a level's range, or listed as absent, must never be requested: on static hosting each one is a 404 in the console and a wasted request. Pinned in Task 6 (`tileUrl`) and Task 7 (`only tiles the manifest lists are requested`).
4. A game build whose settings table has its columns in another order, or lacks one, must be read correctly or refused by name, not silently produce a shifted map. Pinned in Task 1.
5. A tile whose pixel size differs from the settings table must stop the run with the texture named, not produce a layer whose tiles do not meet. Pinned in Task 2.

## Departures from the roadmap

The roadmap's Task 2 was written before the calibration research. Where they differ, this plan follows the research.

- **Nothing is fitted.** The roadmap asked for a transform fitted on control points and for held-out residuals. The research found the game's own formula and parameters, so both grids are computed exactly. The control points stay in the manifest as regression values: the extractor computes their pixels from the formula, and the real-game test compares them with the values that the research derived a second way and checked by eye (data sources, "Control points on Velen and Novigrad"). The by-eye bounds there, 8 px at most, are the evidence for the roadmap's 2 m criterion; no test can measure a residual, because signposts are not drawn in either layer.
- **Coarser minimap levels are built with a 2 × 2 box average, not Lanczos.** Every output pixel depends on one 2 × 2 block of one tile, so tile seams cannot appear and no neighbouring tile has to be loaded. Lanczos reaches across tile borders. At exactly half size the box average is a correct low-pass filter.
- **Region bounds come from the game's visibility rectangle**, the area its own map shows, and each layer is clipped to it. This also hides the black border of the level-0 image, which covers 44% of Velen's.
- **`/` lists the regions and does not redirect**, so the page has a meaning before a region is chosen and the links carry the game's own region names.
- **The camera limits are continuous.** The view has a minimum and a maximum resolution and no fixed list of zoom steps, because the two layers have different resolutions and the view must not move when the layer changes.
- **`readCamera`, `worldToPixel` and the tile rules are tested in the `unit` project.** `ol/tilegrid/TileGrid`, `ol/proj` and `ol/View` run in Node; checked in a prototype on 2026-12-08.

Prototypes: the map, route and camera forms in Tasks 6 and 7 ran in Browser Mode and type-checked under the project's strict options on 2026-12-08; the sharp forms in Task 2 ran in Node 26. The findings are in [stack decisions](../../stack.md), sections Vite and TanStack Router, Testing and Sharp.

---

### Task 1: Map settings and the two grids

Layout: [data sources](../../data-sources.md), section Map calibration, subsections "Where the parameters come from" and "Formulas".

**Files:**
- Create: `tools/extract/map-settings.ts`, `tools/tiles/calibration.ts`
- Modify: `tools/extract/regions.ts` (export `dlcChunks`)
- Test: `tests/tiles/map-settings.test.ts`, `tests/tiles/calibration.test.ts`

**Interfaces:**
- Consumes: `Game` from `tools/extract/game.ts`; `parseResource` from `tools/extract/cr2w.ts`; `RegionSource`, `WORLD_DESCRIPTION_CLASS` and `dlcChunks` (exported by this task; it was private) from `tools/extract/regions.ts`; `StoredFields` and `storedFields` from `tools/extract/stored-fields.ts`; `CorruptInput` from `tools/extract/errors.ts`; `LayerKind` from `src/data/schema.ts`.
- Produces, from `tools/extract/regions.ts`: `export function dlcChunks(game: Game, className: string): ReadonlyArray<{ readonly file: string; readonly fields: StoredFields }>`, unchanged except for the `export`.
- Produces, from `tools/extract/map-settings.ts`:

  ```ts
  export interface MapSettings {
    readonly worldSize: number            // metres, W
    readonly tileCount: number            // minimap tiles per edge, N
    readonly minimapTextureSize: number   // pixels
    readonly interiorTextureSize: number  // pixels
    readonly mapTextureSize: number       // pixels
    readonly minLod: number
    readonly maxLod: number
    readonly visible: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number }
  }
  export function parseMapSettingsTable(text: string, file: string): ReadonlyMap<string, MapSettings>
  export function settingsFromWorldDescription(fields: StoredFields): MapSettings | undefined
  export function readMapSettings(game: Game, region: RegionSource): MapSettings | undefined
  ```

  - `visible` is in the game's map units: 2,048 units span `W`, the origin is world (0, 0), Y is north.
  - `parseMapSettingsTable` reads a `;`-separated table with one header row. Lines end with CRLF or LF and every line ends with a `;`. Columns are found by header name, never by position: `world size`, `tile number`, `minimap texture size`, `interior texture size`, `world map texture size`, `worldmap min lod`, `worldmap max lod`, `vminx`, `vmaxx`, `vminy`, `vmaxy`, and the key column `map area`. A missing column throws `CorruptInput` with offset 0 and the column name in `reason`; a cell that is not a finite number throws `CorruptInput` with the offset of its line and the column name in `reason`. Blank lines are skipped.
  - `settingsFromWorldDescription` reads the properties `worldMiniMapSize`, `worldMiniMapTileCount`, `worldMiniMapExteriorTextureSize`, `worldMiniMapInteriorTextureSize`, `worldMiniMapTextureSize`, `worldMiniMapMinLod`, `worldMiniMapMaxLod`, `worldMiniMapVminX`, `worldMiniMapVmaxX`, `worldMiniMapVminY`, `worldMiniMapVmaxY`, each with `fields.number(name) ?? 0`. A property that is absent is 0, because the container omits a property that has its default; a property stored with another type throws `CorruptInput`, as every `StoredFields` accessor does. It returns `undefined` when the size or the tile count is not positive.
  - `readMapSettings` decodes `gameplay/globals/minimap_settings.csv` as UTF-8 and returns the row whose `map area` is one of `region.areaNames`, if its `worldSize` is positive. Otherwise it returns the settings of the first entry of `dlcChunks(game, WORLD_DESCRIPTION_CLASS)` whose `fields.string("worldName")` equals `region.gameWorld`. Otherwise `undefined`. A game without the table is not an error.

- Produces, from `tools/tiles/calibration.ts`:

  ```ts
  export interface GameTile { readonly kind: LayerKind; readonly level: number; readonly x: number; readonly y: number; readonly path: string }
  export function parseTilePath(path: string, gameWorld: string): GameTile | undefined

  export interface PlannedTile { readonly z: number; readonly x: number; readonly y: number; readonly path: string }
  export interface LayerPlan {
    readonly kind: LayerKind
    readonly tileSize: number
    readonly origin: { readonly x: number; readonly y: number }
    readonly resolutions: ReadonlyArray<number>
    readonly tiles: ReadonlyArray<PlannedTile>      // sorted by z, then x, then y
    readonly outsideGrid: number
    readonly outsideLods: number
  }
  export function planRegional(settings: MapSettings, tiles: ReadonlyArray<GameTile>): LayerPlan | undefined
  export function planOutdoor(settings: MapSettings, tiles: ReadonlyArray<GameTile>): LayerPlan | undefined
  export function boundsOf(settings: MapSettings): { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
  export function layerPixel(plan: Pick<LayerPlan, "origin" | "resolutions">, world: { readonly x: number; readonly y: number }): { readonly x: number; readonly y: number }
  ```

  - `parseTilePath` accepts `gameplay/gui_new/maps/<world>/level<L>/tile<X>x<Y>.jpg` (painted, `kind` `regional`) and `gameplay/gui_new/minimaps/<world>/tile<X>x<Y>.jpg` (minimap, `kind` `outdoor`, `level` 0), at the start of the path or after a `/`, so the Toussaint prefix `dlc/bob/data/` is accepted. `X` and `Y` may be negative. Any other path, or another world, is `undefined`.
  - `planRegional`: the published levels are level 0 and the levels from `minLod` to `maxLod`, those of them that have at least one tile inside the grid, in ascending order; `z` is the index in that list. A level-`L` tile `(X, Y)` is inside the grid when both are from 0 to `2^L − 1`. It is published as `x = X`, `y = 2^L − 1 − Y`. The resolution of level `L` is `W / (mapTextureSize × 2^L)`. `tileSize` is `mapTextureSize`. `outsideLods` counts tiles of other levels; `outsideGrid` counts tiles of a published level outside its grid. No published tile: `undefined`.
  - `planOutdoor`: a tile `(X, Y)` is inside the grid when both are from 0 to `N − 1`, and is published as `x = X`, `y = N − 1 − Y`. The finest resolution is `W / N / minimapTextureSize`. With `K` the smallest number for which every tile has the same `(x >> K, y >> K)`, there are `K + 1` levels, the game's tiles are at `z = K`, and level `z` has the finest resolution times `2^(K − z)`. Only the `z = K` tiles are in `tiles`; Task 2 builds the others. No tile inside the grid: `undefined`.
  - Both: `origin` is `(−W/2, W/2)`.
  - `boundsOf`: each `visible` value times `W / 2048`, clamped to `−W/2 … W/2`.
  - `layerPixel`: `((x − origin.x) / finest, (origin.y − y) / finest)`, with `finest` the last resolution.

- [ ] **Step 1: Write the failing test `tests/tiles/map-settings.test.ts`**

The table text is written by hand in the game's layout; no row is copied from the game.

```ts
import { expect, test } from "vitest"
import { CorruptInput } from "../../tools/extract/errors.ts"
import { parseMapSettingsTable, settingsFromWorldDescription } from "../../tools/extract/map-settings.ts"
import { storedFields } from "../../tools/extract/stored-fields.ts"
import { corruptInput } from "../extraction/helpers.ts"

const HEADER =
  "map name;world size;tile number;minimap texture size;interior texture size;world map texture size;worldmap min lod;worldmap max lod;minimap texture extension;interior texture extension;world map extension (UNUSED!);vminx;vmaxx;vminy;vmaxy;sminx;smaxx;sminy;smaxy;minzoom;maxzoom;zoom12;zoom23;zoom34;gradient scale;preview_available;map area;"
const TABLE = [
  HEADER,
  "none;0.0;0.0;0.0;0.0;0.0;0;0;<whatever>;<whatever>;<whatever>;0;0;0;0;0;0;0;0;0;0;-1;-1;-1;1;0;AN_Undefined;",
  "fixture_land;512.0;2.0;64.0;2048.0;64.0;0;1;<jpg>;<png>;<png>;-1024;1024;-1024;1024;-1024;1024;-1024;1024;1;8;1;2;4;0.5;1;AN_FixtureLand;",
  "",
].join("\r\n")

test("the settings table is read by column name and keyed by map area", () => {
  const table = parseMapSettingsTable(TABLE, "minimap_settings.csv")
  expect([...table.keys()]).toEqual(["AN_Undefined", "AN_FixtureLand"])
  expect(table.get("AN_FixtureLand")).toEqual({
    worldSize: 512,
    tileCount: 2,
    minimapTextureSize: 64,
    interiorTextureSize: 2048,
    mapTextureSize: 64,
    minLod: 0,
    maxLod: 1,
    visible: { minX: -1024, maxX: 1024, minY: -1024, maxY: 1024 },
  })
  expect(parseMapSettingsTable(TABLE.replaceAll("\r\n", "\n"), "t.csv").get("AN_FixtureLand")?.tileCount).toBe(2)
})

test("columns are found by name, not by position", () => {
  const swapped = TABLE.replace("world size;tile number", "tile number;world size").replace("512.0;2.0;64.0", "2.0;512.0;64.0")
  expect(parseMapSettingsTable(swapped, "t.csv").get("AN_FixtureLand")?.worldSize).toBe(512)
})

test("a missing column or a cell that is not a number names the file and the column", () => {
  const missing = (): unknown => parseMapSettingsTable(TABLE.replace("tile number", "tiles"), "t.csv")
  expect(missing).toThrow(CorruptInput)
  expect(missing).toThrow(/tile number/)
  const text = (): unknown => parseMapSettingsTable(TABLE.replace("512.0;2.0", "wide;2.0"), "t.csv")
  expect(text).toThrow(CorruptInput)
  expect(text).toThrow(/world size/)
})

test("a world description gives the same settings, with an absent number as 0 and a number of another type refused", () => {
  const properties = storedFields("bob.reddlc", "chunk 1", {
    worldName: "bob",
    worldMiniMapSize: 8000,
    worldMiniMapTileCount: 32,
    worldMiniMapExteriorTextureSize: 512,
    worldMiniMapInteriorTextureSize: 2048,
    worldMiniMapTextureSize: 1024,
    worldMiniMapMinLod: 2,
    worldMiniMapMaxLod: 4,
    worldMiniMapVminX: -660,
    worldMiniMapVmaxX: 600,
    worldMiniMapVminY: -740,
  })
  expect(settingsFromWorldDescription(properties)).toEqual({
    worldSize: 8000,
    tileCount: 32,
    minimapTextureSize: 512,
    interiorTextureSize: 2048,
    mapTextureSize: 1024,
    minLod: 2,
    maxLod: 4,
    visible: { minX: -660, maxX: 600, minY: -740, maxY: 0 },
  })
  expect(settingsFromWorldDescription(storedFields("bob.reddlc", "chunk 2", { worldName: "empty" }))).toBeUndefined()
  const wrong = corruptInput(() => settingsFromWorldDescription(storedFields("bob.reddlc", "chunk 3", { worldMiniMapSize: "8000" })))
  expect(wrong).toMatchObject({ file: "bob.reddlc", reason: "chunk 3: worldMiniMapSize is not a number" })
})
```

- [ ] **Step 2: Write the failing test `tests/tiles/calibration.test.ts`**

The Velen parameters and the Downwarren pixels are the measured values in the Map calibration section.

```ts
import { expect, test } from "vitest"
import type { MapSettings } from "../../tools/extract/map-settings.ts"
import { boundsOf, type GameTile, layerPixel, parseTilePath, planOutdoor, planRegional } from "../../tools/tiles/calibration.ts"

const VELEN: MapSettings = {
  worldSize: 8625,
  tileCount: 46,
  minimapTextureSize: 512,
  interiorTextureSize: 2048,
  mapTextureSize: 1024,
  minLod: 2,
  maxLod: 4,
  visible: { minX: -500, maxX: 910, minY: -510, maxY: 785 },
}
const DOWNWARREN = { x: 1446.2646484375, y: -328.7046813964844 }
const regional = (level: number, x: number, y: number): GameTile => ({ kind: "regional", level, x, y, path: `level${level}/tile${x}x${y}.jpg` })
const outdoor = (x: number, y: number): GameTile => ({ kind: "outdoor", level: 0, x, y, path: `tile${x}x${y}.jpg` })

test("tile paths are recognised for one world, with or without an expansion prefix", () => {
  expect(parseTilePath("gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg", "novigrad")).toEqual({
    kind: "regional",
    level: 4,
    x: 15,
    y: 14,
    path: "gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg",
  })
  expect(parseTilePath("dlc/bob/data/gameplay/gui_new/minimaps/bob/tile7x24.jpg", "bob")).toMatchObject({ kind: "outdoor", level: 0, x: 7, y: 24 })
  expect(parseTilePath("gameplay/gui_new/maps/spiral/level2/tile1x-1.jpg", "spiral")).toMatchObject({ x: 1, y: -1 })
  expect(parseTilePath("gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg", "bob")).toBeUndefined()
  expect(parseTilePath("gameplay/gui_new/maps/novigrad/tile1x1.jpg", "novigrad")).toBeUndefined()
  expect(parseTilePath("gameplay/gui_new/minimaps/novigrad/level2/tile1x1.jpg", "novigrad")).toBeUndefined()
  expect(parseTilePath("gameplay/gui_new/interiors/novigrad_cave.png", "novigrad")).toBeUndefined()
  expect(parseTilePath("xgameplay/gui_new/maps/novigrad/level4/tile1x1.jpg", "novigrad")).toBeUndefined()
})

test("the bounds are the visibility rectangle in metres, inside the world square", () => {
  expect(boundsOf(VELEN)).toEqual({ minX: -2105.712890625, minY: -2147.8271484375, maxX: 3832.3974609375, maxY: 3305.96923828125 })
  expect(boundsOf({ ...VELEN, visible: { minX: -4000, maxX: 4000, minY: -1024, maxY: 1024 } })).toEqual({
    minX: -4312.5,
    minY: -4312.5,
    maxX: 4312.5,
    maxY: 4312.5,
  })
})

test("the painted map keeps only the levels the game has and counts rows from the north", () => {
  const tiles = [regional(4, 15, 14), regional(0, 0, 0), regional(2, 1, 1), regional(2, 3, 3), regional(4, 5, 4), regional(2, 1, -1), regional(1, 0, 0), outdoor(18, 15)]
  expect(planRegional(VELEN, tiles)).toEqual({
    kind: "regional",
    tileSize: 1024,
    origin: { x: -4312.5, y: 4312.5 },
    resolutions: [8.4228515625, 2.105712890625, 0.52642822265625],
    tiles: [
      { z: 0, x: 0, y: 0, path: "level0/tile0x0.jpg" },
      { z: 1, x: 1, y: 2, path: "level2/tile1x1.jpg" },
      { z: 1, x: 3, y: 0, path: "level2/tile3x3.jpg" },
      { z: 2, x: 5, y: 11, path: "level4/tile5x4.jpg" },
      { z: 2, x: 15, y: 1, path: "level4/tile15x14.jpg" },
    ],
    outsideGrid: 1,
    outsideLods: 1,
  })
  expect(planRegional(VELEN, [outdoor(18, 15)])).toBeUndefined()
})

test("the minimap is one level, with coarser levels up to the one tile that holds every tile", () => {
  const plan = planOutdoor(VELEN, [outdoor(43, 41), outdoor(18, 15), outdoor(46, 0), regional(4, 5, 4)])
  expect(plan?.resolutions).toEqual([23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375])
  expect(plan?.tiles).toEqual([
    { z: 6, x: 18, y: 30, path: "tile18x15.jpg" },
    { z: 6, x: 43, y: 4, path: "tile43x41.jpg" },
  ])
  expect(plan).toMatchObject({ kind: "outdoor", tileSize: 512, origin: { x: -4312.5, y: 4312.5 }, outsideGrid: 1, outsideLods: 0 })
  expect(planOutdoor(VELEN, [outdoor(7, 7)])?.resolutions).toEqual([0.3662109375])
  expect(planOutdoor(VELEN, [])).toBeUndefined()
})

test("a world point lands on the pixel the calibration section lists", () => {
  const painted = planRegional(VELEN, [regional(0, 0, 0), regional(4, 5, 4)])!
  const minimap = planOutdoor(VELEN, [outdoor(18, 15), outdoor(43, 41)])!
  expect(layerPixel(painted, DOWNWARREN).x).toBeCloseTo(10939.316, 3)
  expect(layerPixel(painted, DOWNWARREN).y).toBeCloseTo(8816.406, 3)
  expect(layerPixel(minimap, DOWNWARREN).x).toBeCloseTo(15725.267, 3)
  expect(layerPixel(minimap, DOWNWARREN).y).toBeCloseTo(12673.583, 3)
  expect(layerPixel(painted, { x: -4312.5, y: 4312.5 })).toEqual({ x: 0, y: 0 })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test --project unit tests/tiles`
Expected: FAIL, cannot find `../../tools/extract/map-settings.ts`.

- [ ] **Step 4: Write `tools/extract/map-settings.ts` and `tools/tiles/calibration.ts`**

From the Interfaces block. `readMapSettings` uses `game.find` before `game.read`, so a missing table falls through to the `.reddlc` search instead of throwing.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test --project unit tests/tiles`
Expected: 9 tests pass.

- [ ] **Step 6: Check the settings of the installed game**

Add to `tests/extraction/real-game.test.ts`, inside its `ATLAS_GAME_ROOT` block:

```ts
test("map settings of every region", () => {
  const game = openGame(root!)
  const settings = new Map(discoverRegions(game).map((region) => [region.gameWorld, readMapSettings(game, region)]))
  expect([...settings.keys()].sort()).toEqual(["bob", "island_of_mist", "kaer_morhen", "novigrad", "prolog_village", "skellige", "spiral", "wyzima_castle"])
  expect(settings.get("novigrad")).toEqual({
    worldSize: 8625,
    tileCount: 46,
    minimapTextureSize: 512,
    interiorTextureSize: 2048,
    mapTextureSize: 1024,
    minLod: 2,
    maxLod: 4,
    visible: { minX: -500, maxX: 910, minY: -510, maxY: 785 },
  })
  expect(settings.get("bob")).toMatchObject({ worldSize: 8000, tileCount: 32, minimapTextureSize: 512, minLod: 2, maxLod: 4, visible: { minX: -660, maxX: 600, minY: -740, maxY: 350 } })
  expect(settings.get("spiral")).toMatchObject({ worldSize: 8000, tileCount: 24, minimapTextureSize: 1024 })
  expect(settings.get("wyzima_castle")).toMatchObject({ worldSize: 3600, tileCount: 9 })
  game.close()
})
```

`spiral` is the check that the row is found by `map area` (`AN_Spiral`) and not by the table's first column, which says `the_spiral`.

Run: `ATLAS_GAME_ROOT="F:/SteamLibrary/steamapps/common/The Witcher 3" pnpm test --project unit tests/extraction/real-game.test.ts`
Expected: PASS. A region missing from the list is a finding for `discoverRegions`, not for this task; report it.

- [ ] **Step 7: Commit**

```bash
git add tools/extract/map-settings.ts tools/extract/regions.ts tools/tiles/calibration.ts tests/tiles tests/extraction/real-game.test.ts
git commit -m "feat: read map settings and compute both tile grids from the game's formula"
```

---

### Task 2: Halving and the tile writer

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `tools/tiles/downsample.ts`, `tools/tiles/build.ts`
- Test: `tests/tiles/downsample.test.ts`, `tests/tiles/build.test.ts`

**Interfaces:**
- Consumes: `LayerPlan`, `PlannedTile` from Task 1; `DecodedTexture` from `tools/extract/textures.ts`; `contentHash`, `directoryHash` from `tools/hash.ts`; `CorruptInput`; `TileLayer` from `src/data/schema.ts`.
- Produces, from `tools/tiles/downsample.ts`:

  ```ts
  export function reduce(rgba: Uint8Array, size: number): Uint8Array
  export function assemble(
    quarters: readonly [Uint8Array | undefined, Uint8Array | undefined, Uint8Array | undefined, Uint8Array | undefined],
    size: number,
  ): Uint8Array | undefined
  export function isTransparent(rgba: Uint8Array): boolean
  ```

  - `reduce` turns a `size × size` RGBA image into one of half the size. `size` is even. For each 2 × 2 block, with `A` the sum of the four alphas and `S` the sum of colour × alpha for one channel: the alpha is `(A + 2) >> 2`; the channel is 0 when `A` is 0 and `floor((2 × S + A) / (2 × A))` otherwise. Weighting by alpha keeps a transparent neighbour from darkening an edge.
  - `assemble` puts four images of `size / 2` into one of `size`, in the order north-west, north-east, south-west, south-east. A missing quarter stays transparent. Four missing quarters give `undefined`.
  - `isTransparent` is true when every alpha is 0.

- Produces, from `tools/tiles/build.ts`:

  ```ts
  export const TILE_QUALITY = 90
  export interface TileSource {
    readonly plan: LayerPlan
    decode(path: string): DecodedTexture
  }
  export interface BuiltLayer {
    readonly layer: Extract<TileLayer, { readonly _tag: "Available" }> | undefined
    readonly sourceTiles: number        // planned tiles written
    readonly transparentTiles: number   // planned tiles skipped because every pixel is transparent
    readonly overviewTiles: number      // tiles of the levels built by halving
    readonly bytes: number
    readonly setting: string            // "webp q90" or "webp lossless"
  }
  export function buildTileLayer(source: TileSource, regionDir: string, options?: { readonly lossless?: boolean }): Promise<BuiltLayer>
  ```

  - Tiles are written to `<regionDir>/tiles/<kind>.tmp/<z>/<x>/<y>.webp`. When all are written the directory is renamed to `<regionDir>/tiles/<kind>-<hash>`, with `<hash>` the `directoryHash` of the members `{ path: "<z>/<x>/<y>.webp", hash: contentHash(bytes) }`. `urlTemplate` is `tiles/<kind>-<hash>/{z}/{x}/{y}.webp`. A `<kind>.tmp` directory left by an earlier failed run is removed first.
  - A decoded tile whose width or height is not `plan.tileSize` throws `CorruptInput` with `file` the texture path, `offset` 0 and both sizes in `reason`.
  - A tile that `isTransparent` is not written.
  - A level that has planned tiles is written from them. A level without planned tiles is built from the level below: the parent of `(x, y)` is `(x >> 1, y >> 1)`, made with `assemble` from the `reduce`d tiles of the level below and written unless it is transparent. Keep the reduced image of a tile only while the level above still needs it; the full-size pixels of a tile are released as soon as it is encoded and reduced. For Velen that bounds the memory at about 150 MB instead of 600 MB.
  - `levels` has one entry per index of `resolutions`. `minX`, `maxX`, `minY`, `maxY` are the bounding box of the written tiles of that level, and `absent` lists the positions inside the box that have no file, sorted by `x`, then `y`. A level without any written tile has `minX` 0, `maxX` −1, `minY` 0, `maxY` −1 and an empty `absent`. Since 2026-12-17 `translucent` lists the written tiles that have a pixel with alpha below 255, sorted the same way; the WebP alpha is lossless, so a tile left off the list decodes fully opaque.
  - No written tile at all: `layer` is `undefined` and no directory is left.
  - Encoding: `sharp(rgba, { raw: { width, height, channels: 4 } }).webp({ quality: TILE_QUALITY }).toBuffer()`, or `.webp({ lossless: true })` when `options.lossless` is set. Encodes may run several at a time; the result must not depend on the order in which they finish.

Facts about sharp 0.35.6 that the tests rely on, each checked in a prototype on 2026-12-08:

- Two encodes of the same pixels are byte-identical.
- Lossy WebP stores alpha exactly: a tile that is opaque on one half and transparent on the other decodes with no wrong alpha value.
- A flat colour comes back within 1 per channel, but a pixel next to a colour edge or an alpha edge can move by tens of levels. A test samples the middle of a flat area.
- `sharp(buffer).raw()` returns three channels for a fully opaque image. Decode with `sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })`; `data` is then RGBA and `info` has `width` and `height`.

- [ ] **Step 1: Install sharp**

Run: `pnpm add -D sharp@0.35.6`
Expected: exits 0, and `node -e "import('sharp').then((m) => console.log(m.default.versions.webp))"` prints a version.

If pnpm refuses the version as younger than a day, add exactly `sharp@0.35.6` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If the install stops with `ERR_PNPM_IGNORED_BUILDS`, read what the named script does, add `<name>: { build: true }` under `permissions` in `pnpm-workspace.yaml` only if the package cannot work without it (otherwise `build: false`), record the reason in `docs/stack.md` under Package manager, and stage both files. If pnpm reports `Packages awaiting approval: <pkg> skills`, the install has still succeeded; name it in the report and leave the decision to the controller.

- [ ] **Step 2: Write the failing test `tests/tiles/downsample.test.ts`**

```ts
import { expect, test } from "vitest"
import { assemble, isTransparent, reduce } from "../../tools/tiles/downsample.ts"

const px = (...pixels: ReadonlyArray<readonly [number, number, number, number]>): Uint8Array => Uint8Array.from(pixels.flat())
const RED = [255, 0, 0, 255] as const
const CLEAR = [0, 0, 0, 0] as const

test("reduce averages each 2 x 2 block, weighting colour by alpha", () => {
  // a 4 x 4 image, row by row; each output pixel comes from one 2 x 2 block
  const input = px(
    RED, RED, [10, 20, 30, 255], [20, 30, 40, 255],
    CLEAR, CLEAR, [30, 40, 50, 255], [41, 50, 60, 255],
    CLEAR, CLEAR, [100, 0, 0, 255], [200, 0, 0, 85],
    CLEAR, CLEAR, CLEAR, CLEAR,
  )
  expect([...reduce(input, 4)]).toEqual([255, 0, 0, 128, 25, 35, 45, 255, 0, 0, 0, 0, 125, 0, 0, 85])
})

test("assemble places four quarters and leaves a missing one transparent", () => {
  const quarter = (value: number): Uint8Array => new Uint8Array(4).fill(value) // one pixel
  expect([...(assemble([quarter(1), undefined, quarter(3), quarter(4)], 2) ?? [])]).toEqual([1, 1, 1, 1, 0, 0, 0, 0, 3, 3, 3, 3, 4, 4, 4, 4])
  expect(assemble([undefined, undefined, undefined, undefined], 2)).toBeUndefined()
})

test("only an image without any alpha is transparent", () => {
  expect(isTransparent(px(CLEAR, [9, 9, 9, 0]))).toBe(true)
  expect(isTransparent(px(CLEAR, [0, 0, 0, 1]))).toBe(false)
})
```

Mark the `input` literal with `// oxfmt-ignore` so the rows stay readable.

- [ ] **Step 3: Write the failing test `tests/tiles/build.test.ts`**

The source is made in memory, so this test needs no fixture game.

```ts
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import { expect, test } from "vitest"
import { CorruptInput } from "../../tools/extract/errors.ts"
import { buildTileLayer, type TileSource } from "../../tools/tiles/build.ts"
import type { LayerPlan } from "../../tools/tiles/calibration.ts"
import { filesOf, tempDir } from "../extraction/helpers.ts"

const SIZE = 64
type Colour = readonly [number, number, number, number]
const YELLOW: Colour = [255, 255, 0, 255]
const CYAN: Colour = [0, 255, 255, 255]
const MAGENTA: Colour = [255, 0, 255, 255]
const CLEAR: Colour = [0, 0, 0, 0]
/** A square image: `left` on the west half, `right` on the east half. */
const image = (left: Colour, right: Colour = left, size = SIZE): Uint8Array => {
  const out = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out.set(x < size / 2 ? left : right, (y * size + x) * 4)
  return out
}
const PLAN: LayerPlan = {
  kind: "outdoor",
  tileSize: SIZE,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  tiles: [
    { z: 1, x: 0, y: 0, path: "cyan" },
    { z: 1, x: 0, y: 1, path: "yellow" },
    { z: 1, x: 1, y: 0, path: "clear" },
    { z: 1, x: 1, y: 1, path: "half" },
  ],
  outsideGrid: 0,
  outsideLods: 0,
}
const PIXELS: Readonly<Record<string, Uint8Array>> = { cyan: image(CYAN), yellow: image(YELLOW), clear: image(CLEAR), half: image(MAGENTA, CLEAR) }
const source = (plan: LayerPlan = PLAN): TileSource => ({
  plan,
  decode: (path) => ({ width: SIZE, height: SIZE, rgba: PIXELS[path] ?? image(CLEAR) }),
})

const pixelAt = async (file: string, x: number, y: number): Promise<Array<number>> => {
  const { data, info } = await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  expect([info.width, info.height, info.channels]).toEqual([SIZE, SIZE, 4])
  return [...data.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)]
}
const near = (actual: ReadonlyArray<number>, expected: Colour): void => {
  expect(actual[3]).toBe(expected[3])
  for (const channel of [0, 1, 2]) expect(Math.abs(actual[channel]! - expected[channel]!)).toBeLessThanOrEqual(2)
}
const rootOf = (dir: string, urlTemplate: string): string => join(dir, urlTemplate.slice(0, urlTemplate.indexOf("/{z}")))

test("the transparent tile has no file and is listed as absent; the coarser level is built by halving", async () => {
  const dir = tempDir()
  const built = await buildTileLayer(source(), dir)
  const layer = built.layer!
  expect(layer.urlTemplate).toMatch(/^tiles\/outdoor-[0-9a-f]{16}\/\{z\}\/\{x\}\/\{y\}\.webp$/)
  const root = rootOf(dir, layer.urlTemplate)
  expect(filesOf(root)).toEqual(["0/0/0.webp", "1/0/0.webp", "1/0/1.webp", "1/1/1.webp"])
  expect(readdirSync(join(dir, "tiles"))).toHaveLength(1)
  expect(layer).toMatchObject({ _tag: "Available", kind: "outdoor", tileSize: SIZE, origin: { x: -256, y: 256 }, resolutions: [8, 4] })
  expect(layer.levels).toEqual([
    { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
    { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
  ])
  expect(built).toMatchObject({ sourceTiles: 3, transparentTiles: 1, overviewTiles: 1, setting: "webp q90" })
  expect(built.bytes).toBe(filesOf(root).reduce((sum, file) => sum + readFileSync(join(root, file)).length, 0))

  // the half tile: opaque magenta on the west, alpha 0 on the east
  near(await pixelAt(join(root, "1/1/1.webp"), 16, 32), MAGENTA)
  expect((await pixelAt(join(root, "1/1/1.webp"), 48, 32))[3]).toBe(0)
  // the level built by halving: each quarter is one tile of the level below
  near(await pixelAt(join(root, "0/0/0.webp"), 16, 16), CYAN)
  expect((await pixelAt(join(root, "0/0/0.webp"), 48, 16))[3]).toBe(0)
  near(await pixelAt(join(root, "0/0/0.webp"), 16, 48), YELLOW)
  near(await pixelAt(join(root, "0/0/0.webp"), 40, 48), MAGENTA)
  expect((await pixelAt(join(root, "0/0/0.webp"), 56, 48))[3]).toBe(0)
})

test("two runs write the same bytes under the same directory name", async () => {
  const first = tempDir()
  const second = tempDir()
  const a = await buildTileLayer(source(), first)
  const b = await buildTileLayer(source(), second)
  expect(a.layer?.urlTemplate).toBe(b.layer?.urlTemplate)
  expect(filesOf(first)).toEqual(filesOf(second))
  for (const file of filesOf(first)) expect(readFileSync(join(first, file)).equals(readFileSync(join(second, file)))).toBe(true)
})

test("a level the plan supplies is written from its own tile, not by halving", async () => {
  const plan: LayerPlan = { ...PLAN, kind: "regional", tiles: [{ z: 0, x: 0, y: 0, path: "yellow" }, ...PLAN.tiles] }
  const dir = tempDir()
  const built = await buildTileLayer(source(plan), dir)
  const root = rootOf(dir, built.layer!.urlTemplate)
  near(await pixelAt(join(root, "0/0/0.webp"), 16, 16), YELLOW)
  near(await pixelAt(join(root, "0/0/0.webp"), 48, 16), YELLOW)
  expect(built).toMatchObject({ sourceTiles: 4, overviewTiles: 0 })
})

test("lossless is recorded in the setting and changes the directory name", async () => {
  const lossy = await buildTileLayer(source(), tempDir())
  const lossless = await buildTileLayer(source(), tempDir(), { lossless: true })
  expect(lossless.setting).toBe("webp lossless")
  expect(lossless.layer?.urlTemplate).not.toBe(lossy.layer?.urlTemplate)
})

test("a tile of the wrong size stops the build and names the texture", async () => {
  const small: TileSource = {
    plan: PLAN,
    decode: (path) => (path === "yellow" ? { width: 32, height: 32, rgba: image(YELLOW, YELLOW, 32) } : source().decode(path)),
  }
  const dir = tempDir()
  await expect(buildTileLayer(small, dir)).rejects.toThrow(CorruptInput)
  await expect(buildTileLayer(small, dir)).rejects.toThrow(/yellow/)
})

test("a layer whose tiles are all transparent is not available and leaves nothing behind", async () => {
  const dir = tempDir()
  const empty: LayerPlan = { ...PLAN, tiles: [{ z: 1, x: 1, y: 0, path: "clear" }] }
  const built = await buildTileLayer(source(empty), dir)
  expect(built.layer).toBeUndefined()
  expect(built).toMatchObject({ sourceTiles: 0, transparentTiles: 1, overviewTiles: 0, bytes: 0 })
  expect(filesOf(dir)).toEqual([])
})
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test --project unit tests/tiles/downsample.test.ts tests/tiles/build.test.ts`
Expected: FAIL, cannot find `../../tools/tiles/downsample.ts`.

- [ ] **Step 5: Write `tools/tiles/downsample.ts` and `tools/tiles/build.ts`**

From the Interfaces block. Build the returned layer as a plain object and decode it: that brands its numbers and checks its shape. Do not cast. Decoding with the union schema gives the union type, so narrow the result to the `Available` variant with the tagged union's own guard or member schema (look up what `Schema.TaggedUnion` exposes in Effect 4.2.1), and throw `CorruptInput` if it is not `Available`.

- [ ] **Step 6: Run the checks and commit**

Run: `pnpm test --project unit tests/tiles && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 9 new tests pass with the 9 of Task 1; the other commands exit 0.

```bash
git add package.json pnpm-lock.yaml tools/tiles/downsample.ts tools/tiles/build.ts tests/tiles/downsample.test.ts tests/tiles/build.test.ts
git commit -m "feat: write WebP tile sets with levels built by exact halving"
```

---

### Task 3: The tile stage, the control points and the fixture tiles

**Files:**
- Create: `tools/tiles/control-points.ts`, `tools/tiles/stage.ts`, `tools/fixtures/tiles.ts`
- Modify: `tools/extract/run.ts`, `tools/fixtures/build.ts`, `tests/extraction/run.test.ts`, `tests/extraction/fixture-game.test.ts`
- Test: `tests/tiles/stage.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2; from Plan 02 `ExtractContext`, `ExtractOptions`, `runExtract` (`tools/extract/run.ts`), `buildFeatures` (`tools/extract/features.ts`), `RegionSource`, `CoverageCollector`, `FixturePart`, `FIXTURE_PARTS`, `TextureFixture`; `fixtureGame`, `emptyDir`, `readJson` from `tests/extraction/helpers.ts`; from the schema `Feature`, `ControlPoint`, `TileLayer`, `RegionManifest`.
- Produces, from `tools/tiles/control-points.ts`:

  ```ts
  export const CONTROL_POINT_TAGS: Readonly<Record<string, ReadonlyArray<{ readonly sourceTag: string; readonly heldOut: boolean }>>>
  export function controlPointsFor(
    gameWorld: string,
    features: ReadonlyArray<Feature>,
    plans: ReadonlyArray<LayerPlan>,
    report: (missingTag: string) => void,
  ): ReadonlyArray<ControlPoint>
  ```

  - `CONTROL_POINT_TAGS` is keyed by game world. `novigrad`: `downwarren`, `crossroads_inn`, `temple_bridge_south`, `oxenfurt_west`, `mudwell`, `shipwreck_shore`, `demolished_mansion`, `gustfields_vinyards`, `marauders_bridge`, `popiels_tower`, all with `heldOut` false, then `novigrad_garrison`, `ep1_arnskrone_castle`, `grassy_knoll_lighthouse`, `reef_fort` with `heldOut` true. `fixture_land`: `fixture_crossing`, not held out. Other worlds have no entry until roadmap Task 5.
  - A tag is matched to the feature with that `sourceTag` and `pinType` `RoadSign`; `popiels_tower` is also the tag of a harbour, which is not the control point. A tag without such a feature is passed to `report` and yields nothing.
  - Each matched tag yields one control point per plan, in the order of the tags and then of the plans: `name` the tag, `featureId` the feature's ID, `world` the feature's x and y, `layer` the plan's kind, `pixel` from `layerPixel`, `heldOut` from the table.

- Produces, from `tools/tiles/stage.ts`:

  ```ts
  export interface RegionTiles {
    readonly bounds: RegionManifest["bounds"]
    readonly layers: ReadonlyArray<TileLayer>          // always two: regional, then outdoor
    readonly controlPoints: ReadonlyArray<ControlPoint>
  }
  export function buildRegionTiles(
    context: ExtractContext,
    region: RegionSource,
    regionDir: string,
    features: ReadonlyArray<Feature>,
    detail: boolean,
  ): Promise<RegionTiles>
  ```

  - The region's tiles are the entries of `context.textures.entries` for which `parseTilePath(entry.path, region.gameWorld)` is defined.
  - With settings: `bounds` is `boundsOf(settings)`. Without settings: `context.coverage.unresolved({ kind: "map-settings", reference: region.gameWorld, reason: "no settings row and no world description" })`, both layers are `Unavailable` with reason `not-in-build`, there are no control points, and `bounds` is the box around the features' positions (around the origin when there are none) grown by 1 m on every side, so that it is never empty.
  - For each kind: no plan, or a build without a written tile, gives `Unavailable` with `not-in-build`. A plan in a region that is not `detail` gives `Unavailable` with `not-extracted`, and nothing is decoded. Otherwise `buildTileLayer` with a source whose `decode` is `context.textures.find` then `context.textures.decode`.
  - Coverage, one `source` row per region and kind with the families `regional-tiles` and `outdoor-tiles` (Plan 02's `buildCoverage` adds each family's total row and, for the known game build, its expected count): `found` is the number of the kind's tile files; `emitted` is `sourceTiles`; `skipped` has the non-zero counts among `outside-grid`, `outside-lod-range`, `transparent`, and `not-extracted` (the planned tiles of a region that is not `detail`). A detail region with an outdoor layer adds a row `outdoor-overview-tiles` with `found` and `emitted` both `overviewTiles`. Each built layer adds `context.coverage.encoding({ region, layer, setting, bytes })`.
  - Control points are computed from the plans of the layers that were built, so a region that is not `detail` has none. The `report` callback the stage passes to `controlPointsFor` adds `context.coverage.unresolved({ kind: "control-point", reference: "<gameWorld>/<tag>", reason: "no RoadSign feature with this tag" })`; add a stage test that removes the fixture's `fixture_crossing` feature from the input and expects exactly that row.

- Modifies `tools/extract/run.ts`, in the region loop of `extractOpened(game, textures, out, detailRegions)`:
  - Remove the private `Stage<T>` alias and the `featuresStage` constant, and call the features stage directly. It is synchronous, so it is not awaited: `const { file, features } = buildFeatures(context, region, regionDir)`. Here `features` is the array.
  - After it, and before the region's manifest is written: `const tiles = await buildRegionTiles(context, region, regionDir, features, detailRegions.includes(region.id))`. The manifest takes `bounds`, `layers` and `controlPoints` from it.
  - This replaces the `decodeBounds(...)` box of the pins, the two `Unavailable` layers and the empty `controlPoints` that Plan 02 wrote. Remove `decodeBounds` and the `RegionFeatures` import, which nothing uses any more.
  - Later plans call their stages the same way, directly and with `extractOpened`'s locals; only a stage that returns a promise is awaited.
- Produces, from `tools/fixtures/tiles.ts`: `export const tilesPart: FixturePart`, added to `FIXTURE_PARTS` in `tools/fixtures/build.ts`.

The fixture part:

- One resource in `startup.bundle`, `gameplay/globals/minimap_settings.csv`, compression 1: the three lines of `TABLE` in Task 1's test (the header, the `none` row, the `fixture_land` row), each ending with `;` and CRLF. So the fixture world is 512 m wide, has a 2 × 2 minimap of 64-pixel tiles, and painted levels 0 and 1 of 64-pixel tiles.
- Textures, all 64 × 64, format 8, one colour per image unless noted:

  | Texture path | Pixels | Published as |
  |---|---|---|
  | `gameplay/gui_new/maps/fixture_land/level0/tile0x0.jpg` | white | regional z 0 (0, 0) |
  | `gameplay/gui_new/maps/fixture_land/level1/tile0x0.jpg` | red | regional z 1 (0, 1) |
  | `gameplay/gui_new/maps/fixture_land/level1/tile1x0.jpg` | green | regional z 1 (1, 1) |
  | `gameplay/gui_new/maps/fixture_land/level1/tile0x1.jpg` | blue | regional z 1 (0, 0) |
  | (no `level1/tile1x1.jpg`) | | regional z 1 (1, 0) absent |
  | `gameplay/gui_new/minimaps/fixture_land/tile0x0.jpg` | yellow | outdoor z 1 (0, 1) |
  | `gameplay/gui_new/minimaps/fixture_land/tile1x0.jpg` | west half magenta, east half alpha 0 | outdoor z 1 (1, 1) |
  | `gameplay/gui_new/minimaps/fixture_land/tile0x1.jpg` | cyan | outdoor z 1 (0, 0) |
  | `gameplay/gui_new/minimaps/fixture_land/tile1x1.jpg` | alpha 0 everywhere | outdoor z 1 (1, 0) absent |

  Colours are full or zero in each channel, as the texture writer requires. No strings.

- [ ] **Step 1: Write the failing test `tests/tiles/stage.test.ts`**

```ts
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { Schema } from "effect"
import { beforeAll, expect, test } from "vitest"
import { AtlasEntry, CoverageReport, RegionManifest } from "../../src/data/schema.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { emptyDir, fixtureGame, readJson } from "../extraction/helpers.ts"

const gameRoot = fixtureGame()
const out = emptyDir()
let entry: AtlasEntry
let manifestFile = ""
let manifest: RegionManifest

beforeAll(async () => {
  entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] })
  manifestFile = join(out, entry.regions.find((region) => region.id === "fixture-land")!.manifest)
  manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestFile))
}, 60_000)

test("the fixture region has both layers on one grid", () => {
  expect(manifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 })
  expect(manifest.layers.map((layer) => [layer._tag, layer.kind])).toEqual([
    ["Available", "regional"],
    ["Available", "outdoor"],
  ])
  for (const layer of manifest.layers) {
    expect(layer).toMatchObject({ tileSize: 64, origin: { x: -256, y: 256 }, resolutions: [8, 4] })
  }
  const [regional, outdoor] = manifest.layers
  expect(regional).toMatchObject({
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
      { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
    ],
  })
  expect(outdoor).toMatchObject({
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
      { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
    ],
  })
})

test("every listed tile is a file next to the manifest and no absent tile is", () => {
  for (const layer of manifest.layers) {
    if (layer._tag !== "Available") continue
    const file = (z: number, x: number, y: number): string =>
      join(dirname(manifestFile), layer.urlTemplate.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)))
    expect(existsSync(file(0, 0, 0))).toBe(true)
    expect(existsSync(file(1, 0, 0))).toBe(true)
    expect(existsSync(file(1, 0, 1))).toBe(true)
    expect(existsSync(file(1, 1, 1))).toBe(true)
    expect(existsSync(file(1, 1, 0))).toBe(false)
  }
})

test("the signpost is a control point at the same world position on both layers", () => {
  expect(manifest.controlPoints).toEqual([
    { name: "fixture_crossing", featureId: "fixture-land/RoadSign/fixture_crossing", world: { x: 100, y: 50 }, layer: "regional", pixel: { x: 89, y: 51.5 }, heldOut: false },
    { name: "fixture_crossing", featureId: "fixture-land/RoadSign/fixture_crossing", world: { x: 100, y: 50 }, layer: "outdoor", pixel: { x: 89, y: 51.5 }, heldOut: false },
  ])
})

test("the coverage report counts the tiles and records the encoding", () => {
  const report = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, entry.coverage)))
  const row = (family: string) => report.sources.find((source) => source.family === family && source.region === "fixture-land")
  expect(row("regional-tiles")).toMatchObject({ found: 4, emitted: 4, skipped: [] })
  expect(row("outdoor-tiles")).toMatchObject({ found: 4, emitted: 3, skipped: [{ reason: "transparent", count: 1 }] })
  expect(row("outdoor-overview-tiles")).toMatchObject({ found: 1, emitted: 1 })
  // the report sorts encodings by region, then layer
  expect(report.encodings.map((encoding) => [encoding.region, encoding.layer, encoding.setting])).toEqual([
    ["fixture-land", "outdoor", "webp q90"],
    ["fixture-land", "regional", "webp q90"],
  ])
  expect(report.encodings.every((encoding) => encoding.bytes > 0)).toBe(true)
})

test("a region outside the detail list gets its bounds but no tiles", async () => {
  const bare = emptyDir()
  const bareEntry = await runExtract({ gameRoot, out: bare, detailRegions: [] })
  const file = join(bare, bareEntry.regions.find((region) => region.id === "fixture-land")!.manifest)
  const bareManifest = Schema.decodeUnknownSync(RegionManifest)(readJson(file))
  expect(bareManifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 })
  expect(bareManifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ])
  expect(bareManifest.controlPoints).toEqual([])
  expect(existsSync(join(dirname(file), "tiles"))).toBe(false)
  const report = Schema.decodeUnknownSync(CoverageReport)(readJson(join(bare, bareEntry.coverage)))
  expect(report.sources.find((source) => source.family === "outdoor-tiles" && source.region === "fixture-land")).toMatchObject({
    found: 4,
    emitted: 0,
    skipped: [{ reason: "not-extracted", count: 4 }],
  })
  expect(report.encodings).toEqual([])
})

test("two runs give the same manifest name", async () => {
  const again = emptyDir()
  const second = await runExtract({ gameRoot, out: again, detailRegions: ["fixture-land"] })
  expect(second.regions).toEqual(entry.regions)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test --project unit tests/tiles/stage.test.ts`
Expected: FAIL: `bounds` is still the pins' box (`{ minX: -20, minY: -70, maxX: 100, maxY: 50 }`) and both layers are `Unavailable` with `not-extracted`.

- [ ] **Step 3: Write `tools/fixtures/tiles.ts` and add it to `tools/fixtures/build.ts`**

- [ ] **Step 4: Write `tools/tiles/control-points.ts` and `tools/tiles/stage.ts`, and call the stage from `tools/extract/run.ts`**

- [ ] **Step 5: Run the checks**

Run: `pnpm test --project unit && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: the 6 new tests pass. Five tests of Plan 02 compare whole values and now fail; change exactly these and nothing else in them:

| File, test | Change |
|---|---|
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | Compare the file list without the paths that contain `/tiles/`; the list keeps `data/.atlas-export`. Apply the hash-in-name check only to the files outside `/tiles/` (a tile is named `<y>.webp` inside a hashed directory) and, as now, not to the marker, which the test leaves out by `EXPORT_MARKER` |
| `tests/extraction/run.test.ts`, "the region manifest has the pins' bounds and both layers unavailable" | Rename it "the region manifest has the map's bounds and both layers"; `bounds` is `{ minX: -256, minY: -256, maxX: 256, maxY: 256 }`; `layers` is `[expect.objectContaining({ _tag: "Available", kind: "regional" }), expect.objectContaining({ _tag: "Available", kind: "outdoor" })]`; `controlPoints` is `expect.any(Array)` |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | Compare only the rows whose family is `areas`, `pin-types`, `pins` or `strings`, and drop the line about `encodings` |
| `tests/extraction/run.test.ts`, "a region without features has bounds of four zeros" | Rename it "a region without features or map settings has bounds of a metre around the origin"; `bounds` is `{ minX: -1, minY: -1, maxX: 1, maxY: 1 }`, the stage's box for a region without settings |
| `tests/extraction/fixture-game.test.ts`, "the fixture game root opens like an installed game" | Replace `expect(cache.entries).toEqual([])` with a check that the entries whose path contains `/maps/` or `/minimaps/` number 8 |

Plan 02's "a second run is byte-identical" stays as it is and now also covers the tiles.

Run: `pnpm run data:fixtures && ls public/data/regions/fixture-land/tiles`
Expected: two directories, `regional-<hash>` and `outdoor-<hash>`. The last line `data:fixtures` prints on stdout is its success line, and a `note:` line on stderr follows it: the fixture build `0.0.0.1` has no measured counts, so its coverage is not compared.

- [ ] **Step 6: Commit**

```bash
git add tools/tiles/control-points.ts tools/tiles/stage.ts tools/fixtures/tiles.ts tools/fixtures/build.ts tools/extract/run.ts tests
git commit -m "feat: add the tile stage with control points and fixture tiles"
```

---

### Task 4: Velen from the installed game

This task changes code only if the game disagrees with the plan. Its product is the real-game test and the recorded findings.

**Files:**
- Create: `tests/tiles/real-game.test.ts`
- Modify: `tests/extraction/real-game.test.ts`, and `docs/data-sources.md` only if a number differs

**Interfaces:**
- Consumes: `runExtract`, `openGame`, `openTextureCache`, the schemas.
- Produces: the checked expectation that the real `velen-novigrad` manifest has the grids below. Later plans' real-game checks may rely on it.

- [ ] **Step 1: Write `tests/tiles/real-game.test.ts`**

The whole file is inside `describe.skipIf(process.env["ATLAS_GAME_ROOT"] === undefined)`. `beforeAll`, with a timeout of 15 minutes, runs `runExtract({ gameRoot, out: emptyDir(), detailRegions: ["velen-novigrad"] })` once and decodes the `velen-novigrad` manifest and the coverage report. `emptyDir` and `readJson` come from `tests/extraction/helpers.ts`, whose own `afterAll` removes the directory. Helpers: `layer(kind)` returns the `Available` layer of that kind and fails the test otherwise; `tileFile(layer, z, x, y)` resolves the URL template next to the manifest; `decodeWebp(file)` uses the sharp form from Task 2.

```ts
const VELEN_BOUNDS = { minX: -2105.712890625, minY: -2147.8271484375, maxX: 3832.3974609375, maxY: 3305.96923828125 }

test("the painted map has the game's four levels", () => {
  expect(manifest.bounds).toEqual(VELEN_BOUNDS)
  expect(layer("regional")).toMatchObject({
    tileSize: 1024,
    origin: { x: -4312.5, y: 4312.5 },
    resolutions: [8.4228515625, 2.105712890625, 1.0528564453125, 0.52642822265625],
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
      { z: 1, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [] },
      { z: 2, minX: 2, maxX: 7, minY: 0, maxY: 5, absent: [] },
      { z: 3, minX: 5, maxX: 15, minY: 1, maxY: 11, absent: [] },
    ],
  })
})

test("the minimap has seven levels, the finest one the game's own", () => {
  const outdoor = layer("outdoor")
  expect(outdoor).toMatchObject({ tileSize: 512, origin: { x: -4312.5, y: 4312.5 } })
  expect(outdoor.resolutions).toEqual([23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375])
  expect(outdoor.levels.map((level) => [level.z, level.minX, level.maxX, level.minY, level.maxY, level.absent.length])).toEqual([
    [0, 0, 0, 0, 0, 0],
    [1, 0, 1, 0, 0, 0],
    [2, 1, 2, 0, 1, 0],
    [3, 2, 5, 0, 3, 2],
    [4, 4, 10, 1, 7, 5],
    [5, 9, 21, 2, 15, 22],
    [6, 18, 43, 4, 30, 117],
  ])
})

test("the coverage report has the measured counts", () => {
  expect(row("regional-tiles")).toMatchObject({ found: 167, emitted: 167, skipped: [] })
  expect(row("outdoor-tiles")).toMatchObject({ found: 585, emitted: 585, skipped: [] })
  expect(row("outdoor-overview-tiles")).toMatchObject({ found: 225, emitted: 225 })
  expect(report.encodings.filter((encoding) => encoding.region === "velen-novigrad").map((encoding) => [encoding.layer, encoding.setting])).toEqual([
    ["outdoor", "webp q90"],
    ["regional", "webp q90"],
  ])
  // every region reports its tile files, so the totals are the texture cache's counts
  expect(report.sources.find((source) => source.family === "regional-tiles" && source.region === undefined)).toMatchObject({ found: 838, expected: 838 })
  expect(report.sources.find((source) => source.family === "outdoor-tiles" && source.region === undefined)).toMatchObject({ found: 1610, expected: 1610 })
  expect(report.unresolved.filter((entry) => entry.kind === "map-settings" || entry.kind === "control-point")).toEqual([])
})

// name, held out, painted-map pixel, minimap pixel: data sources, "Control points on Velen and Novigrad",
// with the mosaic's first tile added back (painted: 5 × 1024 and 1 × 1024; minimap: 18 × 512 and 4 × 512)
const CONTROL: ReadonlyArray<readonly [string, boolean, number, number, number, number]> = [
  ["downwarren", false, 10939.316, 8816.406, 15725.267, 12673.583],
  ["crossroads_inn", false, 9170.486, 7142.414, 13182.573, 10267.22],
  ["temple_bridge_south", false, 9414.964, 4269.517, 13534.011, 6137.431],
  ["oxenfurt_west", false, 11433.782, 6476.252, 16436.062, 9309.612],
  ["mudwell", false, 8654.635, 10424.745, 12441.038, 14985.571],
  ["shipwreck_shore", false, 7050.052, 8315.047, 10134.45, 11952.88],
  ["demolished_mansion", false, 12731.894, 6297.001, 18302.097, 9051.939],
  ["gustfields_vinyards", false, 10038.643, 3393.952, 14430.549, 4878.806],
  ["marauders_bridge", false, 11135.997, 7552.082, 16007.996, 10856.118],
  ["popiels_tower", false, 8644.431, 9662.384, 12426.369, 13889.678],
  ["novigrad_garrison", true, 12778.317, 10047.095, 18368.831, 14442.7],
  ["ep1_arnskrone_castle", true, 13373.496, 4959.852, 19224.4, 7129.787],
  ["grassy_knoll_lighthouse", true, 8308.338, 5099.148, 11943.236, 7330.026],
  ["reef_fort", true, 7653.335, 6432.604, 11001.669, 9246.869],
]

test("the 14 control points are where the calibration section says", () => {
  expect(manifest.controlPoints).toHaveLength(28)
  for (const [name, heldOut, paintedX, paintedY, minimapX, minimapY] of CONTROL) {
    const painted = manifest.controlPoints.find((point) => point.name === name && point.layer === "regional")!
    const minimap = manifest.controlPoints.find((point) => point.name === name && point.layer === "outdoor")!
    expect(painted.heldOut).toBe(heldOut)
    expect(painted.featureId).toBe(`velen-novigrad/RoadSign/${name}`)
    expect(Math.abs(painted.pixel.x - paintedX)).toBeLessThan(0.05)
    expect(Math.abs(painted.pixel.y - paintedY)).toBeLessThan(0.05)
    expect(Math.abs(minimap.pixel.x - minimapX)).toBeLessThan(0.05)
    expect(Math.abs(minimap.pixel.y - minimapY)).toBeLessThan(0.05)
  }
})

test("a published tile is the game's tile, unmoved, at quality 90", async () => {
  // crossroads_inn (a road fork), oxenfurt_west (a town), reef_fort (a coastline): 256 px crops around each point
  for (const [name, kind] of [["crossroads_inn", "regional"], ["crossroads_inn", "outdoor"], ["oxenfurt_west", "regional"], ["oxenfurt_west", "outdoor"], ["reef_fort", "regional"], ["reef_fort", "outdoor"]] as const) {
    const psnr = await cropPsnr(name, kind)
    expect(psnr, `${name} ${kind}`).toBeGreaterThan(34)
  }
})
```

`cropPsnr(name, kind)`: take the control point's pixel on that layer; the tile is `(floor(px / tileSize), floor(py / tileSize))` at the finest level; decode the published WebP and decode the game's own texture (painted: `gameplay/gui_new/maps/novigrad/level4/tile<x>x<15 − y>.jpg`; minimap: `gameplay/gui_new/minimaps/novigrad/tile<x>x<45 − y>.jpg`) with `openTextureCache`; compare R, G and B over the 256 × 256 square centred on the point, moved inside the tile where it would cross the edge; return `10 × log10(255² / meanSquaredError)`. Measured with sharp 0.35.6 on 2026-12-08: 35.6 to 38.5 dB on these six crops, 36.7 to 39.4 dB over the whole tiles. A value under 34 means the tile is damaged or is not the same tile.

If the control-point feature IDs have another form than `velen-novigrad/RoadSign/<tag>`, use the form Plan 02 defines; the tags do not collide among signposts.

- [ ] **Step 2: Run it**

`row(family)` is the coverage row of that family for `velen-novigrad`.

Plan 02's real-game test "the whole pipeline, twice" compares `coverage.sources` with an exact list and now also writes Velen's tiles twice. In `tests/extraction/real-game.test.ts`, compare only the rows whose family is `areas`, `pin-types`, `pins` or `strings`, and raise that test's timeout to 1,800,000 ms. Its byte-for-byte comparison of the two runs now covers the real tiles, which is the determinism check for sharp on real artwork.

Run: `ATLAS_GAME_ROOT="F:/SteamLibrary/steamapps/common/The Witcher 3" pnpm test --project unit tests/tiles/real-game.test.ts tests/extraction/real-game.test.ts`
Expected: the 5 new tests and Plan 02's real-game tests pass in a few minutes. A count that differs is a finding: correct the code if the code is wrong; if the game differs from the Map calibration section, correct the section and the expected value together and say so in the commit message.

- [ ] **Step 3: Look at the three crops**

Write the six crop pairs (game tile and published tile, side by side, at 100%) to `reference/review/tiles/<name>-<kind>.png` with a scratch script, and view each. The pass criterion is the roadmap's: no ringing around the road, the roofs or the shoreline that the game's tile does not have. If a layer fails, pass `{ lossless: true }` for that layer of that region in `tools/tiles/stage.ts`, rerun, and record the reason next to the constant. Expect lossless to be about 3.6 times larger: 1.19 MB instead of 0.33 MB for a painted tile.

`reference/` is not committed. State the outcome in the commit message.

- [ ] **Step 4: Commit**

```bash
git add tests/tiles/real-game.test.ts tests/extraction/real-game.test.ts docs/data-sources.md tools/tiles/stage.ts
git commit -m "test: pin the Velen tile grids, counts and control points against the installed game"
```

---

### Task 5: The data service and its atoms

Prototype: these exact Effect forms ran in Browser Mode and type-checked under the project's strict options on 2026-12-07; see [stack decisions](../../stack.md), section Loading and storing data.

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `src/main.tsx`, `src/App.tsx`, `tests/app/shell.browser.test.tsx`
- Create: `src/data/atlas-data.ts`
- Test: `tests/data/atlas-data.browser.test.tsx`

**Interfaces:**
- Consumes: `AtlasEntry`, `RegionManifest`, `FeaturesFile`, `StringsFile`, `RegionId`, `LocaleTag` from `src/data/schema.ts`.
- Produces, from `src/data/atlas-data.ts`:

  ```ts
  export class ManifestRequestError extends Schema.TaggedError<ManifestRequestError, { readonly brand: unique symbol }>()("ManifestRequestError", {
    url: Schema.String,
    status: Schema.Finite,
  }) {}
  export class ManifestDecodeError extends Schema.TaggedError<ManifestDecodeError, { readonly brand: unique symbol }>()("ManifestDecodeError", {
    url: Schema.String,
    issue: Schema.String,
  }) {}
  /** The entry manifest at `url` lists no region or locale `id`; no request was made for it. */
  export class ManifestNotListedError extends Schema.TaggedError<ManifestNotListedError, { readonly brand: unique symbol }>()("ManifestNotListedError", {
    url: Schema.String,
    id: Schema.String,
  }) {}
  export type ManifestError = ManifestRequestError | ManifestDecodeError | ManifestNotListedError

  export interface LoadedRegion {
    readonly manifest: RegionManifest
    readonly baseUrl: string
  }

  export class AtlasData extends Context.Service<AtlasData, {
    readonly entry: Effect.Effect<AtlasEntry, ManifestError>
    region(id: RegionId): Effect.Effect<LoadedRegion, ManifestError>
    features(id: RegionId): Effect.Effect<FeaturesFile, ManifestError>
    strings(locale: LocaleTag): Effect.Effect<StringsFile, ManifestError>
  }>()("atlas/data/AtlasData") {
    static readonly layer: Layer.Layer<AtlasData>
  }

  export const DEFAULT_LOCALE: LocaleTag            // "en"
  export const MANIFEST_RETRIES = 1
  export const MANIFEST_RETRY_DELAY = "300 millis"
  export const MANIFEST_IDLE = "5 minutes"

  export const atlasRuntime: Atom.AtomRuntime<AtlasData>
  export const entryAtom: Atom.Atom<AsyncResult.AsyncResult<AtlasEntry, ManifestError>>
  export const regionAtom: (id: RegionId) => Atom.Atom<AsyncResult.AsyncResult<LoadedRegion, ManifestError>>
  export const featuresAtom: (id: RegionId) => Atom.Atom<AsyncResult.AsyncResult<FeaturesFile, ManifestError>>
  export const stringsAtom: (locale: LocaleTag) => Atom.Atom<AsyncResult.AsyncResult<StringsFile, ManifestError>>
  export function failureOf<E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined
  ```

  The atom type annotations above describe the values; let TypeScript infer them rather than writing them out.

  - `entry` requests `<base>atlas.json`, where `<base>` is `import.meta.env.BASE_URL`. It is requested once per page and shared by the other three methods.
  - `region(id)` finds the region in the entry and requests its manifest. `baseUrl` is the manifest's URL up to and including the last `/`; the map resolves `urlTemplate` against it, and `features` resolves `files.features` against it.
  - `strings(locale)` finds the locale in the entry and requests its strings file.
  - A region or locale that the entry does not list fails with `ManifestNotListedError`, `url` the entry's URL `<base>atlas.json` and `id` the region ID or locale tag, without a request. A manifest the entry lists but the host answers with 404 is a `ManifestRequestError` with status 404, like any other failed request.
  - A request that fails or returns a status outside 200–299 is retried `MANIFEST_RETRIES` time after `MANIFEST_RETRY_DELAY`, then fails with `ManifestRequestError`; `status` is 0 when there was no response. A body that is not JSON (for example the preview server's HTML page when `atlas.json` is missing) or that does not decode fails with `ManifestDecodeError` and is not retried. Add a test for the not-JSON body: one request, `ManifestDecodeError`.
  - `failureOf` returns the typed error of a failed result and `undefined` for anything else.
  - Each atom family is `Atom.family((key) => atlasRuntime.atom(...).pipe(Atom.setIdleTTL(MANIFEST_IDLE)))`.

The request helper, exactly, because the order of retry and decode is what the tests pin:

```ts
const fetchJson = <S extends Schema.ConstraintDecoder<unknown>>(url: string, schema: S): Effect.Effect<S["Type"], ManifestError> =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url)
      if (!response.ok) throw response.status
      return await response.text()
    },
    catch: (cause) => new ManifestRequestError({ url, status: typeof cause === "number" ? cause : 0 }),
  }).pipe(
    Effect.retry({ times: MANIFEST_RETRIES, schedule: Schedule.spaced(MANIFEST_RETRY_DELAY) }),
    Effect.flatMap((text) =>
      Effect.try({
        try: () => Schema.decodeUnknownSync(schema)(JSON.parse(text)),
        catch: (cause) => new ManifestDecodeError({ url, issue: String(cause) }),
      }),
    ),
  )
```

The layer is `Layer.effect(AtlasData, Effect.gen(function* () { const entry = yield* Effect.cached(fetchJson(...)); ... return AtlasData.of({ ... }) }))`, with each method written with `Effect.fn`. Inside an effect the service is read with `yield* AtlasData`. `failureOf` reads `result.cause.reasons[0]` when `AsyncResult.isFailure(result)` and returns its `error` when that reason's `_tag` is `"Fail"`.

- [ ] **Step 1: Install the atom packages**

Run: `pnpm add @effect/atom-react@4.2.1 @effect/platform-browser@4.2.1`
Expected: exits 0. Both must be on the same version as `effect`.

If pnpm refuses a version as younger than a day, add exactly the refused one of `@effect/atom-react@4.2.1` and `@effect/platform-browser@4.2.1` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm reports `Packages awaiting approval: <pkg> skills`, the install has still succeeded; name it in the report and leave the decision to the controller.

- [ ] **Step 2: Write the failing test `tests/data/atlas-data.browser.test.tsx`**

```tsx
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { Schema } from "effect"
import { AsyncResult, AtomRegistry } from "effect/reactivity"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { failureOf, featuresAtom, type ManifestError, regionAtom, stringsAtom } from "../../src/data/atlas-data.ts"
import { LocaleTag, RegionId } from "../../src/data/schema.ts"

const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id)
const locale = (tag: string): LocaleTag => Schema.decodeSync(LocaleTag)(tag)

const ENTRY = {
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
  locales: [{ tag: "en", table: "en", strings: "data/strings/en.bbbbbbbbbbbbbbbb.json" }],
  coverage: "data/coverage.cccccccccccccccc.json",
}
const MANIFEST = {
  id: "fixture-land",
  gameWorld: "fixture_land",
  bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
  layers: [],
  controlPoints: [],
  files: { features: "features.dddddddddddddddd.json" },
}
const FEATURES = { region: "fixture-land", features: [] }
const STRINGS = { locale: "en", strings: { "9000000": "Fixture Land" } }

const serve = (files: Readonly<Record<string, unknown>>, status: Readonly<Record<string, number>> = {}) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    if (url in status) return new Response("no", { status: status[url]! })
    if (url in files) return new Response(JSON.stringify(files[url]))
    return new Response("no", { status: 404 })
  })
const ALL = {
  "/atlas.json": ENTRY,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": MANIFEST,
  "/data/regions/fixture-land/features.dddddddddddddddd.json": FEATURES,
  "/data/strings/en.bbbbbbbbbbbbbbbb.json": STRINGS,
}
const urls = (spy: ReturnType<typeof serve>): Array<string> => spy.mock.calls.map((call) => String(call[0])).sort()
const show = (node: ReactNode) => render(<RegistryContext.Provider value={AtomRegistry.make()}>{node}</RegistryContext.Provider>)

function Region({ id, label }: { id: RegionId; label: string }) {
  const result = useAtomValue(regionAtom(id))
  const error = failureOf(result)
  const text = AsyncResult.isSuccess(result)
    ? `${label}: ${result.value.manifest.gameWorld} at ${result.value.baseUrl}`
    : error === undefined
      ? `${label}: loading`
      : `${label}: ${error._tag} ${error.url} ${detailOf(error)}`
  return <p>{text}</p>
}
function detailOf(error: ManifestError): string | number {
  switch (error._tag) {
    case "ManifestRequestError":
      return error.status
    case "ManifestDecodeError":
      return "decode"
    case "ManifestNotListedError":
      return error.id
  }
}
function Features({ id }: { id: RegionId }) {
  const result = useAtomValue(featuresAtom(id))
  const text = AsyncResult.isSuccess(result) ? `features: ${result.value.features.length}` : "features: waiting"
  return <p>{text}</p>
}
function Strings({ tag }: { tag: LocaleTag }) {
  const result = useAtomValue(stringsAtom(tag))
  const text = AsyncResult.isSuccess(result) ? `string: ${result.value.strings["9000000"]}` : "strings: waiting"
  return <p>{text}</p>
}

afterEach(() => {
  vi.restoreAllMocks()
})

test("two readers of one region cause one request for each file", async () => {
  const spy = serve(ALL)
  await show(
    <>
      <Region id={region("fixture-land")} label="first" />
      <Region id={region("fixture-land")} label="second" />
      <Features id={region("fixture-land")} />
      <Strings tag={locale("en")} />
    </>,
  )
  await expect.element(page.getByText("first: fixture_land at /data/regions/fixture-land/")).toBeVisible()
  await expect.element(page.getByText("second: fixture_land at /data/regions/fixture-land/")).toBeVisible()
  await expect.element(page.getByText("features: 0")).toBeVisible()
  await expect.element(page.getByText("string: Fixture Land")).toBeVisible()
  expect(urls(spy)).toEqual(Object.keys(ALL).sort())
})

test("a wrong field type is a decode error and is not retried", async () => {
  const manifestUrl = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"
  const spy = serve({ ...ALL, [manifestUrl]: { ...MANIFEST, bounds: { ...MANIFEST.bounds, minX: "-256" } } })
  await show(<Region id={region("fixture-land")} label="bad" />)
  await expect.element(page.getByText(`bad: ManifestDecodeError ${manifestUrl} decode`)).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", manifestUrl])
})

test("an HTTP 404 is a request error after one retry", async () => {
  const manifestUrl = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"
  const spy = serve(ALL, { [manifestUrl]: 404 })
  await show(<Region id={region("fixture-land")} label="gone" />)
  await expect.element(page.getByText(`gone: ManifestRequestError ${manifestUrl} 404`)).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", manifestUrl, manifestUrl])
})

test("a region the entry does not list fails without a request of its own", async () => {
  const spy = serve(ALL)
  await show(<Region id={region("atlantis")} label="unknown" />)
  await expect.element(page.getByText("unknown: ManifestNotListedError /atlas.json atlantis")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json"])
})

test("a network failure has status 0", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"))
  await show(<Region id={region("fixture-land")} label="offline" />)
  await expect.element(page.getByText("offline: ManifestRequestError /atlas.json 0")).toBeVisible()
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test --project browser tests/data/atlas-data.browser.test.tsx`
Expected: FAIL, cannot find `../../src/data/atlas-data.ts`.

- [ ] **Step 4: Write `src/data/atlas-data.ts`**

Service examples in the current form are in `node_modules/effect/ai-docs/src/01_effect/03_services/01_service.ts`.

- [ ] **Step 5: Provide one atom registry to the app**

In `src/App.tsx`, wrap the router in `<RegistryContext.Provider value={registry}>`, with `registry` a prop of type `AtomRegistry.AtomRegistry`. `src/main.tsx` passes `AtomRegistry.make()`. Update `tests/app/shell.browser.test.tsx` to pass a fresh registry in each `render`.

- [ ] **Step 6: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 5 new browser tests pass with the rest; the other commands exit 0. If the first browser run fails with `Failed to fetch dynamically imported module`, run it once more: that is Vite optimising the newly imported packages.

```bash
git add src/data/atlas-data.ts src/App.tsx src/main.tsx tests/data/atlas-data.browser.test.tsx tests/app/shell.browser.test.tsx package.json pnpm-lock.yaml
git commit -m "feat: load manifests through one Effect service and atoms"
```

---

### Task 6: Layer geometry, the camera, the URL fields and names

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `src/map/region.ts`, `src/map/camera.ts`, `src/state/url.ts`, `src/data/names.ts`
- Test: `tests/map/region.test.ts`, `tests/map/camera.test.ts`, `tests/state/url.test.ts`, `tests/data/names.test.ts`

**Interfaces:**
- Consumes: `TileLayer`, `RegionManifest`, `LayerKind`, `WorldPoint`, `LayerPixels`, `RegionId`, `StringId`, `StringsFile`, `AtlasEntry` from `src/data/schema.ts`.
- Produces, from `src/map/region.ts`:

  ```ts
  export type AvailableLayer = Extract<TileLayer, { readonly _tag: "Available" }>
  export function worldToPixel(layer: AvailableLayer, point: WorldPoint): { readonly x: LayerPixels; readonly y: LayerPixels }
  export function pixelToWorld(layer: AvailableLayer, pixel: { readonly x: LayerPixels; readonly y: LayerPixels }): WorldPoint
  export function tileGridFor(layer: AvailableLayer): TileGrid
  export function projectionFor(manifest: RegionManifest): Projection
  export function tileUrl(layer: AvailableLayer, baseUrl: string, z: number, x: number, y: number): string | undefined
  export function availableLayers(manifest: RegionManifest): ReadonlyArray<AvailableLayer>
  export function effectiveLayer(manifest: RegionManifest, requested: LayerKind | undefined): LayerKind | undefined
  export function viewLimits(manifest: RegionManifest): { readonly minResolution: number; readonly maxResolution: number }
  ```

  - `worldToPixel` and `pixelToWorld` use the layer's origin and its last resolution, as `layerPixel` does in the tools.
  - `tileGridFor`: `new TileGrid({ origin: [origin.x, origin.y], resolutions, tileSize })` from `ol/tilegrid/TileGrid`. No `extent`: `tileUrl` decides which tiles exist.
  - `projectionFor`: `new Projection({ code: "atlas:<id>", units: "m", extent: [minX, minY, maxX, maxY] })` from `ol/proj`.
  - `tileUrl`: `undefined` when the manifest has no level with that `z`, when `x` or `y` is outside the level's range, or when the tile is in `absent`; otherwise `baseUrl` followed by the template with `{z}`, `{x}` and `{y}` replaced.
  - `effectiveLayer`: the requested kind when that layer is available; otherwise `regional` when available; otherwise the first available layer's kind; `undefined` when none is.
  - `viewLimits`: with at least one available layer, `maxResolution` is the largest first resolution among them and `minResolution` is half the smallest last resolution, so the finest artwork can be enlarged twice. With none, `maxResolution` is the larger side of the bounds divided by 512 and `minResolution` is that divided by 64.

- Produces, from `src/map/camera.ts`:

  ```ts
  export interface Camera { readonly x: number; readonly y: number; readonly res: number }
  export function readCamera(view: View): Camera
  export function applyCamera(view: View, camera: Camera): void
  ```

  - `readCamera` rounds the centre to 0.1 m and the resolution to 3 significant digits: these are the values that go into the URL.
  - `applyCamera` does nothing when `readCamera(view)` already equals `camera`; otherwise it sets the centre and the resolution. The comparison is what keeps the URL's echo of a move from snapping the view to the rounded values.

- Produces, from `src/state/url.ts`:

  ```ts
  export const SEARCH_FIELDS = {
    x: Schema.Finite,
    y: Schema.Finite,
    res: Schema.Finite.check(Schema.isGreaterThan(0)),
    layer: LayerKind,
  } as const
  export type RegionSearch = { readonly [K in keyof typeof SEARCH_FIELDS]: (typeof SEARCH_FIELDS)[K]["Type"] | undefined }
  export function parseRegionSearch(input: Record<string, unknown>): RegionSearch
  export function cameraOf(search: RegionSearch): Camera | undefined
  ```

  - `parseRegionSearch` loops over the entries of `SEARCH_FIELDS` and decodes each value on its own with `Schema.decodeUnknownOption`; an absent or invalid value becomes `undefined`. It never throws, and its result has every key. Every key must be present because TanStack Router lays the validated search over the raw one: a key the validator omits keeps its raw, invalid value.
  - A later plan adds a search param by adding one entry to `SEARCH_FIELDS`.
  - `cameraOf` returns a camera only when `x`, `y` and `res` are all defined.
  - Task 7 adds the two hooks to this file, once the route they name exists.

- Produces, from `src/data/names.ts`:

  ```ts
  export function textOf(strings: StringsFile | undefined, id: StringId | undefined): string | undefined
  export function regionName(region: AtlasEntry["regions"][number], strings: StringsFile | undefined): string
  ```

  `regionName` joins the region's resolved names with ` · ` (space, middle dot U+00B7, space). When none resolves, or the strings are not loaded, it returns the region ID.

- [ ] **Step 1: Install OpenLayers**

Run: `pnpm add ol@10.11.0`
Expected: exits 0.

If pnpm refuses the version as younger than a day, add exactly `ol@10.11.0` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm reports `Packages awaiting approval: <pkg> skills`, the install has still succeeded; name it in the report and leave the decision to the controller.

- [ ] **Step 2: Write the failing test `tests/map/region.test.ts`**

The layer values are the published Velen grids from the Map calibration section, with one tile marked absent to exercise the rule.

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { RegionManifest, WorldPoint } from "../../src/data/schema.ts"
import { availableLayers, effectiveLayer, pixelToWorld, projectionFor, tileGridFor, tileUrl, viewLimits, worldToPixel } from "../../src/map/region.ts"

const PAINTED = {
  _tag: "Available",
  kind: "regional",
  urlTemplate: "tiles/regional-0123456789abcdef/{z}/{x}/{y}.webp",
  tileSize: 1024,
  origin: { x: -4312.5, y: 4312.5 },
  resolutions: [8.4228515625, 2.105712890625, 1.0528564453125, 0.52642822265625],
  levels: [
    { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
    { z: 1, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [] },
    { z: 2, minX: 2, maxX: 7, minY: 0, maxY: 5, absent: [] },
    { z: 3, minX: 5, maxX: 15, minY: 1, maxY: 11, absent: [{ x: 5, y: 1 }] },
  ],
}
const MINIMAP = {
  _tag: "Available",
  kind: "outdoor",
  urlTemplate: "tiles/outdoor-fedcba9876543210/{z}/{x}/{y}.webp",
  tileSize: 512,
  origin: { x: -4312.5, y: 4312.5 },
  resolutions: [23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375],
  levels: [{ z: 6, minX: 18, maxX: 43, minY: 4, maxY: 30, absent: [] }],
}
const manifestOf = (layers: ReadonlyArray<unknown>, bounds = { minX: -2105.712890625, minY: -2147.8271484375, maxX: 3832.3974609375, maxY: 3305.96923828125 }): RegionManifest =>
  Schema.decodeUnknownSync(RegionManifest)({ id: "velen-novigrad", gameWorld: "novigrad", bounds, layers, controlPoints: [], files: { features: "features.0000000000000000.json" } })
const MANIFEST = manifestOf([PAINTED, MINIMAP])
const painted = availableLayers(MANIFEST)[0]!
const minimap = availableLayers(MANIFEST)[1]!
const world = (x: number, y: number): WorldPoint => Schema.decodeSync(WorldPoint)({ x, y })
const DOWNWARREN = world(1446.2646484375, -328.7046813964844)
const BASE = "/data/regions/velen-novigrad/"

test("world to pixel and back, on both layers", () => {
  expect(worldToPixel(painted, DOWNWARREN).x).toBeCloseTo(10939.316, 3)
  expect(worldToPixel(painted, DOWNWARREN).y).toBeCloseTo(8816.406, 3)
  expect(worldToPixel(minimap, DOWNWARREN).x).toBeCloseTo(15725.267, 3)
  expect(worldToPixel(minimap, DOWNWARREN).y).toBeCloseTo(12673.583, 3)
  for (const layer of [painted, minimap]) {
    const back = pixelToWorld(layer, worldToPixel(layer, DOWNWARREN))
    expect(Math.abs(back.x - DOWNWARREN.x)).toBeLessThan(0.001)
    expect(Math.abs(back.y - DOWNWARREN.y)).toBeLessThan(0.001)
  }
  // the origin is the north-west corner; pixel rows grow to the south while world Y grows to the north
  expect(worldToPixel(painted, world(-4312.5, 4312.5))).toEqual({ x: 0, y: 0 })
  expect(worldToPixel(painted, world(-4312.5, 4212.5)).y).toBeGreaterThan(0)
})

test("the tile grid finds the same ground on a layer with a missing level and on the minimap", () => {
  const point = [DOWNWARREN.x, DOWNWARREN.y]
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 3)).toEqual([3, 10, 8])
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 1)).toEqual([1, 2, 2])
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 0)).toEqual([0, 0, 0])
  expect(tileGridFor(painted).getResolutions()).toEqual(PAINTED.resolutions)
  expect(tileGridFor(minimap).getTileCoordForCoordAndZ(point, 6)).toEqual([6, 30, 24])
  expect(tileGridFor(minimap).getTileCoordForCoordAndZ(point, 0)).toEqual([0, 0, 0])
})

test("a tile URL exists only inside a level's range and outside its absent list", () => {
  expect(tileUrl(painted, BASE, 3, 10, 8)).toBe("/data/regions/velen-novigrad/tiles/regional-0123456789abcdef/3/10/8.webp")
  expect(tileUrl(painted, BASE, 3, 5, 1)).toBeUndefined() // absent
  expect(tileUrl(painted, BASE, 3, 4, 8)).toBeUndefined() // west of the range: the artwork does not start at the grid's origin
  expect(tileUrl(painted, BASE, 3, 10, 0)).toBeUndefined() // north of the range
  expect(tileUrl(painted, BASE, 3, 16, 8)).toBeUndefined()
  expect(tileUrl(painted, BASE, 3, 10, 12)).toBeUndefined()
  expect(tileUrl(painted, BASE, 4, 0, 0)).toBeUndefined() // no such level
  expect(tileUrl(minimap, BASE, 5, 9, 2)).toBeUndefined() // a level this manifest does not list
  expect(tileUrl(painted, BASE, 0, -1, 0)).toBeUndefined()
})

test("the projection, the layer fallback and the zoom limits come from the manifest", () => {
  const projection = projectionFor(MANIFEST)
  expect(projection.getCode()).toBe("atlas:velen-novigrad")
  expect(projection.getUnits()).toBe("m")
  expect(projection.getExtent()).toEqual([-2105.712890625, -2147.8271484375, 3832.3974609375, 3305.96923828125])
  expect(effectiveLayer(MANIFEST, undefined)).toBe("regional")
  expect(effectiveLayer(MANIFEST, "outdoor")).toBe("outdoor")
  const outdoorOnly = manifestOf([{ _tag: "Unavailable", kind: "regional", reason: "not-in-build" }, MINIMAP])
  expect(effectiveLayer(outdoorOnly, "regional")).toBe("outdoor")
  expect(effectiveLayer(outdoorOnly, undefined)).toBe("outdoor")
  const none = manifestOf(
    [
      { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
      { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
    ],
    { minX: -256, minY: -128, maxX: 256, maxY: 128 },
  )
  expect(effectiveLayer(none, "outdoor")).toBeUndefined()
  expect(viewLimits(MANIFEST)).toEqual({ minResolution: 0.18310546875, maxResolution: 23.4375 })
  expect(viewLimits(none)).toEqual({ minResolution: 0.015625, maxResolution: 1 })
})
```

- [ ] **Step 3: Write the failing tests `tests/map/camera.test.ts`, `tests/state/url.test.ts` and `tests/data/names.test.ts`**

```ts
// tests/map/camera.test.ts
import View from "ol/View"
import { Projection } from "ol/proj"
import { expect, test } from "vitest"
import { applyCamera, readCamera } from "../../src/map/camera.ts"

const projection = new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] })

test("the camera is rounded for the URL, and applying the rounded values back does not move the view", () => {
  const view = new View({ projection, center: [-20.04, 30.26], resolution: 0.33333 })
  expect(readCamera(view)).toEqual({ x: -20, y: 30.3, res: 0.333 })
  applyCamera(view, { x: -20, y: 30.3, res: 0.333 })
  expect(view.getCenter()).toEqual([-20.04, 30.26])
  expect(view.getResolution()).toBe(0.33333)
})

test("a different camera moves the view", () => {
  const view = new View({ projection, center: [0, 0], resolution: 1 })
  applyCamera(view, { x: 100, y: 50, res: 0.5 })
  expect(view.getCenter()).toEqual([100, 50])
  expect(view.getResolution()).toBe(0.5)
})
```

```ts
// tests/state/url.test.ts
import { expect, test } from "vitest"
import { cameraOf, parseRegionSearch } from "../../src/state/url.ts"

const EMPTY = { x: undefined, y: undefined, res: undefined, layer: undefined }

test("valid fields are kept and every key is always present", () => {
  expect(parseRegionSearch({ x: 100, y: -50.5, res: 0.5, layer: "outdoor" })).toEqual({ x: 100, y: -50.5, res: 0.5, layer: "outdoor" })
  expect(parseRegionSearch({})).toEqual(EMPTY)
  expect(Object.keys(parseRegionSearch({})).sort()).toEqual(["layer", "res", "x", "y"])
})

test("each invalid field is dropped on its own", () => {
  expect(parseRegionSearch({ x: 100, y: 50, res: 0.5, layer: "satellite" })).toEqual({ x: 100, y: 50, res: 0.5, layer: undefined })
  expect(parseRegionSearch({ x: "east", y: 50, res: 0, layer: "regional" })).toEqual({ x: undefined, y: 50, res: undefined, layer: "regional" })
  expect(parseRegionSearch({ x: Number.NaN, y: Number.POSITIVE_INFINITY, res: -1 })).toEqual(EMPTY)
  expect(parseRegionSearch({ x: null, y: [1], res: {}, layer: 3, extra: "kept out" })).toEqual(EMPTY)
})

test("a camera needs all three numbers", () => {
  expect(cameraOf({ x: 1, y: 2, res: 3, layer: undefined })).toEqual({ x: 1, y: 2, res: 3 })
  expect(cameraOf({ x: 1, y: 2, res: undefined, layer: "outdoor" })).toBeUndefined()
  expect(cameraOf(EMPTY)).toBeUndefined()
})
```

```ts
// tests/data/names.test.ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { regionName, textOf } from "../../src/data/names.ts"
import { AtlasEntry, StringsFile } from "../../src/data/schema.ts"

const strings = Schema.decodeSync(StringsFile)({ locale: "en", strings: { "1053361": "Novigrad", "1079778": "Velen - No Man's Land" } })
const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    { id: "velen-novigrad", manifest: "m.json", nameStringIds: ["1053361", "1079778"] },
    { id: "spiral", manifest: "s.json", nameStringIds: ["42"] },
    { id: "nameless", manifest: "n.json", nameStringIds: [] },
  ],
  locales: [],
  coverage: "c.json",
})
const [velen, spiral, nameless] = entry.regions

test("a region shows every name it has, and its ID when it has none", () => {
  expect(regionName(velen!, strings)).toBe("Novigrad · Velen - No Man's Land")
  expect(regionName(spiral!, strings)).toBe("spiral")
  expect(regionName(nameless!, strings)).toBe("nameless")
  expect(regionName(velen!, undefined)).toBe("velen-novigrad")
})

test("a text is looked up by its ID", () => {
  expect(textOf(strings, velen!.nameStringIds[0])).toBe("Novigrad")
  expect(textOf(strings, spiral!.nameStringIds[0])).toBeUndefined()
  expect(textOf(strings, undefined)).toBeUndefined()
  expect(textOf(undefined, velen!.nameStringIds[0])).toBeUndefined()
})
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test --project unit tests/map tests/state tests/data/names.test.ts`
Expected: FAIL, cannot find `../../src/map/region.ts`.

- [ ] **Step 5: Write the four files**

From the Interfaces block. The one helper worth copying is the decoder of a single search field:

```ts
const pick = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown): S["Type"] | undefined =>
  Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value))
```

- [ ] **Step 6: Run the checks and commit**

Run: `pnpm test --project unit && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 11 new tests pass; the other commands exit 0.

```bash
git add package.json pnpm-lock.yaml src/map/region.ts src/map/camera.ts src/state/url.ts src/data/names.ts tests/map tests/state tests/data/names.test.ts
git commit -m "feat: add layer geometry, the camera and the URL search fields"
```

---

### Task 7: The map, the region page and the region list

**Files:**
- Create: `src/map/layers.ts`, `src/map/MapContext.ts`, `src/map/AtlasMap.tsx`, `src/map/atlas-map.css`, `src/map/LayerSwitch.tsx`, `src/routes/Region.tsx`
- Modify: `src/state/url.ts`, `src/router.tsx`, `src/routes/Home.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/i18next.d.ts`, `src/i18n/resources.d.ts`, `tests/app/shell.browser.test.tsx`
- Test: `tests/map/atlas-map.browser.test.tsx`, `tests/routes/region.browser.test.tsx`

**Interfaces:**
- Consumes: Tasks 5 and 6.
- Produces, added to `src/state/url.ts`:

  ```ts
  export function useRegionParam(): RegionId
  export function useRegionSearch(): {
    readonly search: RegionSearch
    setSearch(patch: Partial<RegionSearch>, options?: { readonly replace?: boolean }): void
  }
  ```

  Both use `const regionApi = getRouteApi("/$region")` from `@tanstack/react-router`, not the route object, so this file does not import the router and no import cycle forms. `useRegionParam` returns `regionApi.useParams().region` as a `RegionId`, made with `Schema.decodeSync`, because the router types the param as a `string`. `setSearch` calls the function from `regionApi.useNavigate()` with `search: (prev) => ({ ...prev, ...patch })` and `replace: options?.replace ?? false`; a key set to `undefined` leaves the URL. No component imports `regionRoute`.

- Produces, from `src/map/layers.ts`:

  ```ts
  export function createBaseLayers(region: LoadedRegion, projection: Projection): ReadonlyArray<TileLayer<TileImage>>
  export function showBaseLayer(map: OlMap, kind: LayerKind | undefined): void
  ```

  - One OpenLayers layer per available manifest layer, in manifest order: `new TileLayer({ visible: false, extent: [minX, minY, maxX, maxY] of the bounds, properties: { kind }, source: new TileImage({ projection, tileGrid: tileGridFor(layer), transition: 0, tileUrlFunction: ([z, x, y]) => tileUrl(layer, region.baseUrl, z, x, y) }) })`. `TileLayer` is `ol/layer/Tile`, `TileImage` is `ol/source/TileImage`. The layer `extent` clips drawing and tile requests to the bounds.
  - `showBaseLayer` makes the layer whose `kind` property equals `kind` visible and hides the other base layers. It touches only layers that have a `kind` property, so later plans' overlays are left alone.

- Produces, from `src/map/MapContext.ts`:

  ```ts
  export const MapContext: React.Context<OlMap | null>
  export function useMap(): OlMap      // use(MapContext); throws an Error outside AtlasMap
  ```

- Produces, from `src/map/AtlasMap.tsx`:

  ```ts
  export interface AtlasMapProps {
    readonly region: LoadedRegion
    readonly camera: Camera | undefined           // undefined: fit the region's bounds
    readonly layer: LayerKind | undefined         // undefined: no base layer is available
    readonly onCameraChange: (camera: Camera) => void
    readonly onMapReady?: (map: OlMap) => void    // tests read the view through this
    readonly children?: React.ReactNode           // rendered inside MapContext once the map exists
  }
  export function AtlasMap(props: AtlasMapProps): React.ReactNode
  ```

  - Renders `<div className="atlas-map" role="application" aria-label={t("map.label")} tabIndex={0}>` and, once the map exists, `<MapContext value={map}>{children}</MapContext>`.
  - One effect, depending on `props.region` only, creates the map and its cleanup disposes it (`map.setTarget(undefined)`, then `map.dispose()`): `new View({ projection, extent, ...viewLimits(manifest), constrainOnlyCenter: true, showFullExtent: true })` with `projection = projectionFor(manifest)` and `extent` the bounds; `new OlMap({ target, view, controls: [], layers: [...createBaseLayers(region, projection)] })`; then `view.fit(extent, { size: map.getSize() })`, which must come after the map has its target; then `map.on("moveend", …)` calling the latest `onCameraChange` with `readCamera(view)`; then `onMapReady`.
  - `controls: []` because the default zoom buttons carry English titles that are not in the catalog. The default interactions stay: drag, wheel, pinch, and with focus on the map the arrow keys, `+` and `-`.
  - Neither callback prop is a dependency of the map effect: a parent passes new arrow functions on every render, and the map must not be recreated for that. Wrap `onCameraChange` and `onMapReady` with React's `useEffectEvent` (stable since React 19.2) and call the wrapped functions from the effect; confirm that `react/exhaustive-deps` in oxlint 1.97.0 accepts it with `[props.region]` as the only dependency. If it does not, keep the latest of both callbacks in one ref that an effect without dependencies updates, and read the ref inside the map effect.
  - A second effect applies `props.camera` with `applyCamera` when it is defined; a third calls `showBaseLayer(map, props.layer)`.
  - The element needs a size, in the tests too. `src/map/atlas-map.css` holds `.atlas-map { width: 100%; height: 70vh; }` and `AtlasMap.tsx` imports it. Plan 04 replaces the rule with the designed layout.

- Produces, from `src/map/LayerSwitch.tsx`:

  ```ts
  export function LayerSwitch(props: { readonly manifest: RegionManifest; readonly value: LayerKind | undefined; readonly onChange: (kind: LayerKind) => void }): React.ReactNode
  ```

  A `<fieldset>` with `<legend>` `map.layerSwitch` and one `<input type="radio" name="layer">` per manifest layer, labelled `map.layer.regional` or `map.layer.outdoor`. The radio of an `Unavailable` layer is `disabled`, and its label is followed by `map.layer.unavailable` in a `<small>`.

- Produces, from `src/routes/Region.tsx`: `export function Region(): React.ReactNode`. It reads `useRegionParam()`, `useDataAtom(regionAtom(id))`, `useDataAtom(entryAtom)`, `useDataAtom(stringsAtom(DEFAULT_LOCALE))` and `useRegionSearch()`. `useDataAtom` (fix wave) reads a data atom like `useAtomValue` and asks again when the page mounts with a failure.
  - While the region loads: a paragraph with `region.loading`.
  - `failureOf(result)` is a `ManifestNotListedError`: an `h2` with `region.notFound` and a link home with `nav.home`.
  - Any other failure, a listed manifest that answers 404 and a failure without a typed error included: an `h2` with `region.loadFailed`.
  - Loaded: an `h2` with `regionName` of the entry's record for this region (the region ID while the entry or the strings are loading), then `<LayerSwitch>`, then `<AtlasMap region={…} camera={cameraOf(search)} layer={effectiveLayer(manifest, search.layer)} onCameraChange={(camera) => setSearch(camera, { replace: true })} />`. A layer change calls `setSearch({ layer }, { replace: true })`.
  - Later plans add children to `AtlasMap` and panels beside it.

- Modifies `src/router.tsx`: add

  ```ts
  export const regionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "$region",
    validateSearch: (input: Partial<RegionSearch> & SearchSchemaInput): RegionSearch => parseRegionSearch(input),
    component: Region,
  })
  ```

  to the root's children. `SearchSchemaInput` is a type export of `@tanstack/react-router`; with it a `<Link to="/$region" params={{ region }}>` needs no `search`, although every key of `RegionSearch` is required. `/about` still wins over the parameter.
- Modifies `src/routes/Home.tsx`: under the intro, an `h2` with `home.regions` and a list with one `<Link to="/$region" params={{ region: region.id }}>` per region of the entry, labelled with `regionName`. While the entry loads the list is absent; when the entry fails to load, a paragraph with `home.noData`.
- Catalog keys added: `region.loading` "Loading the region…", `region.notFound` "There is no such region.", `region.loadFailed` "The region could not be loaded.", `map.label` "Map", `map.layerSwitch` "Artwork", `map.layer.regional` "Regional map", `map.layer.outdoor` "Outdoor minimap", `map.layer.unavailable` "not available", `home.regions` "Regions", `home.noData` "No map data was found. Run the extractor first."

- [ ] **Step 1: Write the failing test `tests/map/atlas-map.browser.test.tsx`**

```tsx
import { Schema } from "effect"
import type OlMap from "ol/Map"
import { Suspense } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import type { LoadedRegion } from "../../src/data/atlas-data.ts"
import { RegionManifest } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { AtlasMap, type AtlasMapProps } from "../../src/map/AtlasMap.tsx"
import type { Camera } from "../../src/map/camera.ts"
import { useMap } from "../../src/map/MapContext.ts"
import "../../src/i18n/i18n.ts"

// 1 x 1 transparent PNG
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
]
const layerOf = (kind: string) => ({
  _tag: "Available",
  kind,
  urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`,
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  levels: LEVELS,
})
const regionOf = (layers: ReadonlyArray<unknown>): LoadedRegion => ({
  baseUrl: "/data/regions/fixture-land/",
  manifest: Schema.decodeUnknownSync(RegionManifest)({
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
    layers,
    controlPoints: [],
    files: { features: "features.0000000000000000.json" },
  }),
})
const BOTH = regionOf([layerOf("regional"), layerOf("outdoor")])
const NONE = regionOf([
  { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
  { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
])

/** Records every image the map asks for and answers each with a transparent pixel. */
const recordImages = (): Array<string> => {
  const requested: Array<string> = []
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, value: string) {
    if (!value.startsWith("data:")) requested.push(value)
    descriptor.set!.call(this, PIXEL)
  })
  return requested
}
const settled = (map: OlMap): Promise<void> => new Promise((resolve) => map.once("rendercomplete", () => resolve()))
const visibleKinds = (map: OlMap): Array<unknown> =>
  map
    .getLayers()
    .getArray()
    .filter((layer) => layer.getVisible())
    .map((layer) => layer.get("kind"))
function Child() {
  return <output>{`layers ${useMap().getLayers().getLength()}`}</output>
}
const frame = (props: AtlasMapProps) => (
  <Suspense fallback={null}>
    <div style={{ width: "512px" }}>
      <AtlasMap {...props}>
        <Child />
      </AtlasMap>
    </div>
  </Suspense>
)
const mount = async (props: Partial<AtlasMapProps> = {}) => {
  let map: OlMap | undefined
  const moves: Array<Camera> = []
  const base: AtlasMapProps = {
    region: BOTH,
    camera: undefined,
    layer: "regional",
    onCameraChange: (camera) => moves.push(camera),
    onMapReady: (ready) => (map = ready),
    ...props,
  }
  const screen = await render(frame(base))
  await expect.poll(() => map).toBeDefined()
  await settled(map!)
  return { map: map!, moves, screen, base }
}

afterEach(() => {
  vi.restoreAllMocks()
})

test("without a camera the map fits the bounds, and children get the map", async () => {
  recordImages()
  const { map, moves } = await mount()
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible()
  await expect.element(page.getByText("layers 2")).toBeVisible()
  expect(map.getView().getCenter()).toEqual([0, 0])
  // 512 m in a 512 px wide element would be 1 m per pixel; the limit is half the finest resolution, 2
  expect(map.getView().getResolution()).toBe(2)
  expect(map.getView().getProjection().getCode()).toBe("atlas:fixture-land")
  expect(visibleKinds(map)).toEqual(["regional"])
  expect(moves.at(-1)).toEqual({ x: 0, y: 0, res: 2 })
})

test("only tiles the manifest lists are requested", async () => {
  const requested = recordImages()
  await mount({ camera: { x: 0, y: 0, res: 4 } })
  expect([...new Set(requested)].sort()).toEqual([
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/0.webp",
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/1.webp",
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/1/1.webp",
  ])
})

test("ten layer switches leave the centre, the resolution and a point's screen position unchanged", async () => {
  recordImages()
  const { map, screen, base } = await mount({ camera: { x: 100, y: 50, res: 4 } })
  const view = map.getView()
  expect(view.getCenter()).toEqual([100, 50])
  view.setCenter([-20.04, 30.26])
  view.setResolution(3.3333)
  await settled(map)
  const before = map.getPixelFromCoordinate([100, 50])
  for (let i = 0; i < 10; i++) {
    const kind = i % 2 === 0 ? "outdoor" : "regional"
    // the camera the URL would hold after the move: the rounded one
    await screen.rerender(frame({ ...base, camera: { x: -20, y: 30.3, res: 3.33 }, layer: kind }))
    await expect.poll(() => visibleKinds(map)).toEqual([kind])
    expect(view.getCenter()).toEqual([-20.04, 30.26])
    expect(view.getResolution()).toBe(3.3333)
    const now = map.getPixelFromCoordinate([100, 50])
    expect(Math.abs(now[0]! - before[0]!)).toBeLessThan(1)
    expect(Math.abs(now[1]! - before[1]!)).toBeLessThan(1)
  }
})

test("a region without layers still shows a map of its bounds", async () => {
  recordImages()
  let map: OlMap | undefined
  await render(frame({ region: NONE, camera: undefined, layer: undefined, onCameraChange: () => {}, onMapReady: (ready) => (map = ready) }))
  await expect.poll(() => map?.getLayers().getLength()).toBe(0)
  await expect.element(page.getByText("layers 0")).toBeVisible()
  expect(map!.getView().getMaxResolution()).toBe(1)
  expect(map!.getView().getMinResolution()).toBe(0.015625)
})

test("the map component was compiled by React Compiler", () => {
  expect(AtlasMap.toString()).toContain("$[")
})
```

The ten-switch test rerenders with the rounded camera the URL would hold, which is what the page does after a move; the view must stay at the unrounded position. The fixture layers limit the view to resolutions from 2 to 8, so every camera in these tests is inside that range. This test file ran against a throwaway component in a prototype on 2026-12-08, with these exact values.

- [ ] **Step 2: Write the failing test `tests/routes/region.browser.test.tsx`**

```tsx
import { AtomRegistry } from "effect/reactivity"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { App } from "../../src/App.tsx"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { createAppRouter } from "../../src/router.tsx"

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
]
const layerOf = (kind: string) => ({ _tag: "Available", kind, urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`, tileSize: 64, origin: { x: -256, y: 256 }, resolutions: [8, 4], levels: LEVELS })
const manifestOf = (id: string, layers: ReadonlyArray<unknown>) => ({
  id,
  gameWorld: id.replaceAll("-", "_"),
  bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
  layers,
  controlPoints: [],
  files: { features: "features.0000000000000000.json" },
})
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      { id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] },
      { id: "outdoor-only", manifest: "data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json", nameStringIds: [] },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]),
  "/data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json": manifestOf("outdoor-only", [{ _tag: "Unavailable", kind: "regional", reason: "not-in-build" }, layerOf("outdoor")]),
  "/data/strings/en.cccccccccccccccc.json": { locale: "en", strings: { "9000000": "Fixture Land" } },
}

let start = ""
beforeEach(() => {
  start = location.href
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    return url in FILES ? new Response(JSON.stringify(FILES[url])) : new Response("no", { status: 404 })
  })
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, _value: string) {
    descriptor.set!.call(this, PIXEL)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, "", start)
})
const open = async (url: string) => {
  history.replaceState(null, "", url)
  return render(<App router={createAppRouter()} registry={AtomRegistry.make()} />)
}
const radio = (name: string) => page.getByRole("radio", { name })

test("the home page lists the regions by name and a link opens one", async () => {
  await open("/")
  await expect.element(page.getByRole("heading", { level: 2, name: en.home.regions })).toBeVisible()
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible()
  await page.getByRole("link", { name: "Fixture Land" }).click()
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible()
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible()
  expect(location.pathname).toBe("/fixture-land")
})

test("a URL with a view and a layer opens at that view", async () => {
  await open("/fixture-land?x=100&y=50&res=4&layer=outdoor")
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked()
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible()
  // the map echoes the same view back, so the URL is unchanged
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(location.search).toBe("?x=100&y=50&res=4&layer=outdoor")
})

test("without a view the fitted view is written to the URL without a new history entry", async () => {
  const entries = history.length
  await open("/fixture-land")
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2")
  expect(history.length).toBe(entries)
  await expect.element(radio(en.map.layer.regional)).toBeChecked()
})

test("an invalid layer falls back to the regional map and an invalid number to the fitted view", async () => {
  await open("/fixture-land?x=east&y=50&res=4&layer=satellite")
  await expect.element(radio(en.map.layer.regional)).toBeChecked()
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2")
})

test("a camera outside the region is clamped", async () => {
  await open("/fixture-land?x=99999&y=10&res=1000")
  await expect.poll(() => location.search).toBe("?x=256&y=10&res=8")
})

test("a layer switch writes the layer, replaces the history entry and keeps the view", async () => {
  await open("/fixture-land?x=100&y=50&res=4")
  await expect.element(radio(en.map.layer.regional)).toBeChecked()
  const entries = history.length
  await radio(en.map.layer.outdoor).click()
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4&layer=outdoor")
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked()
  expect(history.length).toBe(entries)
})

test("a region with one layer ignores a request for the other", async () => {
  await open("/outdoor-only?layer=regional")
  await expect.element(page.getByRole("heading", { level: 2, name: "outdoor-only" })).toBeVisible()
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked()
  await expect.element(radio(en.map.layer.regional)).toBeDisabled()
})

test("an unknown region shows the not-found state and a way home", async () => {
  await open("/atlantis")
  await expect.element(page.getByRole("heading", { level: 2, name: en.region.notFound })).toBeVisible()
  await expect.element(page.getByRole("main").getByRole("link", { name: en.nav.home })).toBeVisible()
})

test("/about is still the about page", async () => {
  await open("/about")
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible()
})
```

Notes for the expectations:

- The fixture layers give `viewLimits` a range of 2 to 8. `res=8` in the clamp test is that maximum, and the centre's `x` is clamped to the bounds' `maxX`, 256. `res=2` in the fitted view is the minimum: the element is wide enough for 1 m per pixel, which the limit does not allow. The clamping behaviour was measured in a prototype with these view options.
- The tests wait for the URL with `expect.poll`; the test that expects no change waits 300 ms first, which is longer than a `moveend` takes to arrive.
- If `Root` has no `<main>` around its outlet, add one; the not-found test looks for the link inside it, because the header also has a home link.
- The radio's accessible name is the label text; the `<small>` for an unavailable layer is outside the `<label>`.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test --project browser tests/map tests/routes`
Expected: FAIL, cannot find `../../src/map/AtlasMap.tsx`.

- [ ] **Step 4: Write the code**

In this order: the catalog keys and `pnpm run i18n:types`; the route in `src/router.tsx` with a placeholder component, so that `/$region` is a known route ID; `useRegionParam` and `useRegionSearch` in `src/state/url.ts`; `src/map/layers.ts`; `src/map/MapContext.ts`; `src/map/AtlasMap.tsx`; `src/map/LayerSwitch.tsx`; `src/routes/Region.tsx` as the route's component; the list in `src/routes/Home.tsx`.

Update `tests/app/shell.browser.test.tsx`: stub `fetch` to answer 404 in `beforeEach`, so the home page's entry request does not reach the network; the existing assertions do not change.

- [ ] **Step 5: Run the checks**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: 5 + 9 new browser tests pass with the rest; every command exits 0.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "feat: show a region's two map layers with the view in the URL"
```

---

### Task 8: The built app on fixture tiles, and Velen by eye

**Files:**
- Modify: `e2e/smoke.spec.ts`
- Create: `tools/review/layer-shots.ts`

**Interfaces:**
- Consumes: the built app; `pnpm run data:fixtures` from Plan 02; the `ATLAS_BASE_URL` convention from Plan 01.
- Produces: `tools/review/layer-shots.ts`, a script later plans reuse for their own review images: `node tools/review/layer-shots.ts --base-url <origin> --out <dir>`.

- [ ] **Step 1: Extend `e2e/smoke.spec.ts`**

```ts
test("the fixture region loads real tiles and a deep link keeps its view", async ({ page }) => {
  const tiles: Array<{ url: string; status: number }> = []
  page.on("response", (response) => {
    if (response.url().endsWith(".webp")) tiles.push({ url: new URL(response.url()).pathname, status: response.status() })
  })
  await page.goto("/")
  await page.getByRole("link", { name: "Fixture Land" }).click()
  await expect(page.getByRole("application", { name: "Map" })).toBeVisible()
  await expect.poll(() => tiles.length).toBeGreaterThan(0)
  expect(tiles.every((tile) => tile.status === 200)).toBe(true)
  expect(tiles.every((tile) => /^\/data\/regions\/fixture-land\/tiles\/regional-[0-9a-f]{16}\/\d\/\d\/\d\.webp$/.test(tile.url))).toBe(true)

  await page.goto("/fixture-land?x=100&y=50&res=2&layer=outdoor")
  await expect(page.getByRole("radio", { name: "Outdoor minimap" })).toBeChecked()
  await page.reload()
  await expect(page.getByRole("radio", { name: "Outdoor minimap" })).toBeChecked()
  expect(new URL(page.url()).search).toBe("?x=100&y=50&res=2&layer=outdoor")
  await expect.poll(() => tiles.some((tile) => tile.url.includes("/tiles/outdoor-"))).toBe(true)
  expect(tiles.every((tile) => tile.status === 200)).toBe(true)
})
```

The existing test "no console errors on load" now also proves that the home page finds `atlas.json`.

- [ ] **Step 2: Run the built fixture app**

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 5 tests pass: three from Plan 01, one from Plan 02 and this one. A 404 for a `.webp` means `tileUrl` let a tile through that the extractor did not write.

Confirm that the CI workflow runs `pnpm run data:fixtures` before `pnpm run build`; Plan 02 added it. If it does not, add it.

- [ ] **Step 3: Write `tools/review/layer-shots.ts`**

A Node script using `import { chromium } from "@playwright/test"`: `chromium.launch()`, `browser.newPage({ viewport: { width: 1280, height: 800 } })`. For each of `downwarren`, `novigrad_garrison` and `reef_fort`, and for each of `regional` and `outdoor`: `page.goto("<base-url>/velen-novigrad?x=<x>&y=<y>&res=0.5&layer=<kind>")`, wait for `page.waitForLoadState("networkidle")`, add a crosshair at the centre of the map element with `page.addStyleTag` (two 1-pixel lines in `::before` and `::after` of `.atlas-map`, 41 pixels long, `mix-blend-mode: difference`), then `page.getByRole("application").screenshot({ path: "<out>/<name>-<kind>.png" })`. The world coordinates, from the Map calibration section: `downwarren` (1446.26, −328.70), `novigrad_garrison` (2414.37, −976.57), `reef_fort` (−283.57, 926.20). These Playwright forms ran in a prototype on 2026-12-08.

- [ ] **Step 4: Compare the layers on Velen**

`data:fixtures` and `extract` both write `public/`, and each replaces the earlier output once the game has been checked; `public/data` carries the marker `.atlas-export`, so neither refuses the other's output. Run the real extract now, and run `pnpm run data:fixtures` again before the next `test:e2e`.

Run:

```bash
pnpm run extract --game-root "F:/SteamLibrary/steamapps/common/The Witcher 3"
pnpm run build
```

Then start `pnpm run preview` as a background process, and run:

```bash
node tools/review/layer-shots.ts --base-url http://localhost:4173 --out reference/review/layers
```

Expected: six images in `reference/review/layers/`. Stop the preview server afterwards. The extract prints no `warning:` line after its success line: a warning names a family whose count differs from the measured counts in `EXPECTED`, which already holds `regional-tiles` and `outdoor-tiles` and is now compared with them; it is a finding to report, as in Task 4.

View each pair. The pass criterion: in both images of a pair the crosshair is on the same feature, the one the Map calibration section names for that point (Downwarren: the village path T-junction; the garrison: the road junction beside the large red-roofed building; Reef Fort: the mainland end of the causeway). The section measured the painted artwork about 0.5 m south of the minimap artwork across Velen, which is one pixel at this zoom; a larger disagreement is a finding to report, with the two images.

Also open `http://localhost:4173/velen-novigrad` at the fitted view and confirm from a screenshot that no black border is visible around the painted map.

- [ ] **Step 5: Commit**

```bash
pnpm run data:fixtures
git add e2e/smoke.spec.ts tools/review/layer-shots.ts
git commit -m "test: load fixture tiles in the built app and add the layer review script"
```

`reference/` is not committed. Put the outcome of Step 4 in the commit message body.

- [ ] **Owner step: confirm the two layers agree**

The owner opens the local preview on real Velen, switches layers at Downwarren and at two other places of their choice, and confirms the artwork agrees. Nothing in this plan or in Plan 04 waits for it.

---

## Out of scope

- Tiles for the regions other than Velen and Novigrad: roadmap Task 5.
- Zoom buttons, styling and the phone layout: Plan 04, from `docs/ui.md`.
- Restoring the last view from storage: Plan 04's `lastViewAtom`.
