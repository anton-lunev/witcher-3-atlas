import { Option, Record, Schema, SchemaTransformation } from "effect";
import { boundsOf } from "../tiles/calibration.ts";
import { utf8Text } from "./bytes.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { type RegionSource, WORLD_DESCRIPTION_CLASS, dlcChunks } from "./regions.ts";
import type { StoredFields } from "./stored-fields.ts";

/** The map parameters of one region, the layout of `docs/data-sources.md`, section Map calibration. */
export interface MapSettings {
  /** Metres, `W`. */
  readonly worldSize: number;
  /** Minimap tiles per edge, `N`. */
  readonly tileCount: number;
  /** Pixels. */
  readonly minimapTextureSize: number;
  /** Pixels. */
  readonly interiorTextureSize: number;
  /** Pixels. */
  readonly mapTextureSize: number;
  readonly minLod: number;
  readonly maxLod: number;
  /** Map units: 2,048 span `W`, the origin is world (0, 0), Y is north. */
  readonly visible: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  };
}

/** The depot path of the base game's settings table; the fixture writer uses it too. */
export const MAP_SETTINGS_TABLE = "gameplay/globals/minimap_settings.csv";
/** The column whose value keys the table's rows. */
const AREA_COLUMN = "map area";

type NumberField = Exclude<keyof MapSettings, "visible"> | keyof MapSettings["visible"];

/** The table's column for each number of the settings. */
const TABLE_COLUMNS: Record.ReadonlyRecord<NumberField, string> = {
  worldSize: "world size",
  tileCount: "tile number",
  minimapTextureSize: "minimap texture size",
  interiorTextureSize: "interior texture size",
  mapTextureSize: "world map texture size",
  minLod: "worldmap min lod",
  maxLod: "worldmap max lod",
  minX: "vminx",
  maxX: "vmaxx",
  minY: "vminy",
  maxY: "vmaxy",
};

/** The world description's property for each number of the settings. */
const DESCRIPTION_PROPERTIES: Record.ReadonlyRecord<NumberField, string> = {
  worldSize: "worldMiniMapSize",
  tileCount: "worldMiniMapTileCount",
  minimapTextureSize: "worldMiniMapExteriorTextureSize",
  interiorTextureSize: "worldMiniMapInteriorTextureSize",
  mapTextureSize: "worldMiniMapTextureSize",
  minLod: "worldMiniMapMinLod",
  maxLod: "worldMiniMapMaxLod",
  minX: "worldMiniMapVminX",
  maxX: "worldMiniMapVmaxX",
  minY: "worldMiniMapVminY",
  maxY: "worldMiniMapVmaxY",
};

/** A cell that holds a finite number and nothing else; an empty cell is not 0. */
const NumberCell = Schema.String.check(Schema.isNonEmpty(), Schema.isTrimmed()).pipe(
  Schema.decodeTo(Schema.Finite, SchemaTransformation.numberFromString),
);
const decodeNumberCell = Schema.decodeOption(NumberCell);

function settingsOf(value: (field: NumberField) => number): MapSettings {
  return {
    worldSize: value("worldSize"),
    tileCount: value("tileCount"),
    minimapTextureSize: value("minimapTextureSize"),
    interiorTextureSize: value("interiorTextureSize"),
    mapTextureSize: value("mapTextureSize"),
    minLod: value("minLod"),
    maxLod: value("maxLod"),
    visible: { minX: value("minX"), maxX: value("maxX"), minY: value("minY"), maxY: value("maxY") },
  };
}

/** A line of the table that is not blank: where it starts and its cells. */
interface Line {
  readonly offset: number;
  readonly cells: ReadonlyArray<string>;
}

/** The lines of `text` that are not blank, split at `;`. */
function linesOf(text: string): ReadonlyArray<Line> {
  const lines: Array<Line> = [];
  let offset = 0;
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.trim() !== "") {
      lines.push({ offset, cells: line.split(";") });
    }
    offset += raw.length + 1;
  }
  return lines;
}

/** The settings that count tiles, pixels or levels: the grid needs each as a non-negative integer. */
const COUNT_FIELDS = [
  "tileCount",
  "minimapTextureSize",
  "interiorTextureSize",
  "mapTextureSize",
  "minLod",
  "maxLod",
] as const;

/**
 * Why the grid could not use `settings`, as a reason about `subject` that
 * names the values by `names`; `undefined` when it could. Refused are a world
 * size that is not finite, a tile number, texture size or level of detail that
 * is not a non-negative integer, and a visible rectangle that `boundsOf` would
 * not make into one with finite, ordered sides. A world size that is not
 * positive gives no region settings and is not checked.
 */
function settingsProblem(
  settings: MapSettings,
  subject: string,
  names: Record.ReadonlyRecord<NumberField, string>,
): string | undefined {
  const { worldSize, visible } = settings;
  if (!(worldSize > 0)) {
    return undefined;
  }
  if (!Number.isFinite(worldSize)) {
    return `${subject} has ${names.worldSize} ${worldSize}, which is not a finite number`;
  }
  const notCount = COUNT_FIELDS.find(
    (field) => !(Number.isInteger(settings[field]) && settings[field] >= 0),
  );
  if (notCount !== undefined) {
    return `${subject} has ${names[notCount]} ${settings[notCount]}, which is not a non-negative integer`;
  }
  const bounds = boundsOf(settings);
  const nan = (["minX", "maxX", "minY", "maxY"] as const).find((field) =>
    Number.isNaN(bounds[field]),
  );
  if (nan !== undefined) {
    return `${subject} has ${names[nan]} ${visible[nan]}, which is not a finite number`;
  }
  for (const [min, max] of [
    ["minX", "maxX"],
    ["minY", "maxY"],
  ] as const) {
    if (bounds[min] > bounds[max]) {
      return `the visible rectangle of ${subject} is inverted: ${names[min]} ${visible[min]} is above ${names[max]} ${visible[max]}`;
    }
  }
  return undefined;
}

/**
 * The rows of the `;`-separated settings table in `text`, keyed by the column
 * `map area`, in row order. Columns are found by their header name. A missing
 * column is corrupt input at offset 0, found before any row is read. A row with
 * another number of cells than the header, without a `map area`, with a `map
 * area` an earlier row has, with a cell that is not a finite number, or whose
 * settings `settingsProblem` refuses, is corrupt input at the offset of
 * its line, counted in UTF-16 code units of `text`. Blank lines are skipped.
 */
export function parseMapSettingsTable(
  text: string,
  file: string,
): ReadonlyMap<string, MapSettings> {
  const [header, ...rows] = linesOf(text);
  const headerCells = header?.cells ?? [];
  const indexOf = (column: string): number => {
    const index = headerCells.indexOf(column);
    if (index === -1) {
      throw new CorruptInput({ file, offset: 0, reason: `the column ${column} is missing` });
    }
    return index;
  };
  const columnIndex = Record.map(TABLE_COLUMNS, indexOf);
  const areaIndex = indexOf(AREA_COLUMN);

  const table = new Map<string, MapSettings>();
  for (const { offset, cells } of rows) {
    const corrupt = (reason: string): CorruptInput => new CorruptInput({ file, offset, reason });
    if (cells.length !== headerCells.length) {
      throw corrupt(`the row has ${cells.length} cells, the header ${headerCells.length}`);
    }
    const area = cells[areaIndex];
    if (area === undefined || area === "") {
      throw corrupt(`the row has no ${AREA_COLUMN}`);
    }
    if (table.has(area)) {
      throw corrupt(`the ${AREA_COLUMN} ${area} is repeated`);
    }
    const settings = settingsOf((field) => {
      const cell = cells[columnIndex[field]] ?? "";
      return Option.getOrThrowWith(decodeNumberCell(cell), () =>
        corrupt(
          `the ${TABLE_COLUMNS[field]} of ${area} is not a finite number: ${JSON.stringify(cell)}`,
        ),
      );
    });
    const problem = settingsProblem(settings, area, TABLE_COLUMNS);
    if (problem !== undefined) {
      throw corrupt(problem);
    }
    table.set(area, settings);
  }
  return table;
}

/**
 * The `maxzoom` of the settings table's row for the first of `areas` it has: the hub map's scale,
 * screen px per map unit, at which the map menu opens it (`HubMap.as` `ReinitializeMap`). Undefined
 * without the table, the column, the row or a finite number.
 */
export function readMaxZoom(game: Game, areas: ReadonlyArray<string>): number | undefined {
  if (game.find(MAP_SETTINGS_TABLE) === undefined) return undefined;
  const [header, ...rows] = linesOf(utf8Text(game.read(MAP_SETTINGS_TABLE), MAP_SETTINGS_TABLE));
  const zoomIndex = header?.cells.indexOf("maxzoom") ?? -1;
  const areaIndex = header?.cells.indexOf(AREA_COLUMN) ?? -1;
  if (zoomIndex === -1 || areaIndex === -1) return undefined;
  for (const area of areas) {
    const row = rows.find(({ cells }) => cells[areaIndex] === area);
    if (row === undefined) continue;
    return Option.getOrUndefined(decodeNumberCell(row.cells[zoomIndex] ?? ""));
  }
  return undefined;
}

/**
 * The settings in the properties of a `CR4WorldDescriptionDLC` chunk. An absent
 * property is 0, the default the container omits; `undefined` when the world
 * size or the tile count is not positive.
 */
export function settingsFromWorldDescription(fields: StoredFields): MapSettings | undefined {
  const settings = settingsOf((field) => fields.number(DESCRIPTION_PROPERTIES[field]) ?? 0);
  return settings.worldSize > 0 && settings.tileCount > 0 ? settings : undefined;
}

/**
 * The settings of `region`: the row of `gameplay/globals/minimap_settings.csv`
 * for the first of its area names whose row has a positive world size;
 * otherwise those of the first world description of the `.reddlc` files whose
 * `worldName` is the region's world; otherwise `undefined`. A game without the
 * table is not an error. Settings from a world description that
 * `settingsProblem` refuses are corrupt input for its `.reddlc` at offset 0.
 */
export function readMapSettings(game: Game, region: RegionSource): MapSettings | undefined {
  if (game.find(MAP_SETTINGS_TABLE) !== undefined) {
    const table = parseMapSettingsTable(
      utf8Text(game.read(MAP_SETTINGS_TABLE), MAP_SETTINGS_TABLE),
      MAP_SETTINGS_TABLE,
    );
    for (const area of region.areaNames) {
      const settings = table.get(area);
      if (settings !== undefined && settings.worldSize > 0) {
        return settings;
      }
    }
  }
  const description = dlcChunks(game, WORLD_DESCRIPTION_CLASS).find(
    ({ fields }) => fields.string("worldName") === region.gameWorld,
  );
  if (description === undefined) {
    return undefined;
  }
  const settings = settingsFromWorldDescription(description.fields);
  if (settings === undefined) {
    return undefined;
  }
  const problem = settingsProblem(
    settings,
    `the world description of ${region.gameWorld}`,
    DESCRIPTION_PROPERTIES,
  );
  if (problem !== undefined) {
    // The properties are already decoded, so the offset is 0, as for every stored field.
    throw new CorruptInput({ file: description.file, offset: 0, reason: problem });
  }
  return settings;
}
