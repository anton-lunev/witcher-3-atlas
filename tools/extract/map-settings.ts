import { Option, Schema, SchemaTransformation } from "effect";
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

/** The depot path of the base game's settings table. */
const SETTINGS_TABLE = "gameplay/globals/minimap_settings.csv";
/** The column whose value keys the table's rows. */
const AREA_COLUMN = "map area";

type NumberField = Exclude<keyof MapSettings, "visible"> | keyof MapSettings["visible"];

/** The table's column for each number of the settings. */
const TABLE_COLUMNS: Readonly<Record<NumberField, string>> = {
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
const DESCRIPTION_PROPERTIES: Readonly<Record<NumberField, string>> = {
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

const utf8 = new TextDecoder("utf-8", { fatal: true });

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

/** The lines of `text` that are not blank, split at `;`; the `;` that ends a line does not start a cell. */
function linesOf(text: string): ReadonlyArray<Line> {
  const lines: Array<Line> = [];
  let offset = 0;
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.trim() !== "") {
      lines.push({ offset, cells: (line.endsWith(";") ? line.slice(0, -1) : line).split(";") });
    }
    offset += raw.length + 1;
  }
  return lines;
}

/**
 * The rows of the `;`-separated settings table in `text`, keyed by the column
 * `map area`, in row order. Columns are found by their header name. A missing
 * column is corrupt input at offset 0; a cell that is not a finite number, or a
 * row without a `map area`, is corrupt input at the offset of its line, counted
 * in UTF-16 code units of `text`. Blank lines are skipped.
 */
export function parseMapSettingsTable(
  text: string,
  file: string,
): ReadonlyMap<string, MapSettings> {
  const [header, ...rows] = linesOf(text);
  const indexOf = (column: string): number => {
    const index = header?.cells.indexOf(column) ?? -1;
    if (index === -1) {
      throw new CorruptInput({ file, offset: 0, reason: `the column ${column} is missing` });
    }
    return index;
  };
  // Every column is checked before the first row, so a table without rows is refused too.
  for (const column of [...Object.values(TABLE_COLUMNS), AREA_COLUMN]) {
    indexOf(column);
  }

  const table = new Map<string, MapSettings>();
  for (const { offset, cells } of rows) {
    const corrupt = (reason: string): CorruptInput => new CorruptInput({ file, offset, reason });
    const area = cells[indexOf(AREA_COLUMN)];
    if (area === undefined || area === "") {
      throw corrupt(`the row has no ${AREA_COLUMN}`);
    }
    table.set(
      area,
      settingsOf((field) => {
        const column = TABLE_COLUMNS[field];
        const cell = cells[indexOf(column)] ?? "";
        return Option.getOrThrowWith(decodeNumberCell(cell), () =>
          corrupt(`the ${column} of ${area} is not a finite number: ${JSON.stringify(cell)}`),
        );
      }),
    );
  }
  return table;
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

/** The text of the settings table, decoded as UTF-8; text that is not UTF-8 is corrupt input. */
function tableText(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new CorruptInput({
      file: SETTINGS_TABLE,
      offset: 0,
      reason: "the table is not valid UTF-8",
    });
  }
}

/**
 * The settings of `region`: the row of `gameplay/globals/minimap_settings.csv`
 * for the first of its area names whose row has a positive world size;
 * otherwise those of the first world description of the `.reddlc` files whose
 * `worldName` is the region's world; otherwise `undefined`. A game without the
 * table is not an error.
 */
export function readMapSettings(game: Game, region: RegionSource): MapSettings | undefined {
  if (game.find(SETTINGS_TABLE) !== undefined) {
    const table = parseMapSettingsTable(tableText(game.read(SETTINGS_TABLE)), SETTINGS_TABLE);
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
  return description === undefined ? undefined : settingsFromWorldDescription(description.fields);
}
