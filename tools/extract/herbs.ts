import { Order, Schema } from "effect";
import {
  type HerbKind,
  HerbsFile,
  type RegionId,
  type WorldPosition,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { encodeTag } from "./ids.ts";
import { stableJson } from "./json.ts";
import type { RegionInteriors } from "./interiors.ts";
import { type LootPlacement, createNearIndex, floorLocator } from "./loot-placements.ts";
import type { LootIndex } from "./loot.ts";
import type { RegionSource } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

/** Two herbs of one kind within this distance are one, metres: alternative layers repeat herbs. */
export const HERB_REPEAT_METRES = 0.1;

const PER_METRE = 100;

/** `value` in metres rounded to centimetres, as the herbs and containers files write a position. */
export const centimetres = (value: number): number => Math.round(value * PER_METRE) / PER_METRE + 0;

/** The ID of the herb of `item` at the rounded position `x`, `y`, `z`, as `HerbPoints` defines it. */
export const herbId = (
  region: RegionId | string,
  item: string,
  x: number,
  y: number,
  z: number,
): string => `${region}/W3Herb/${encodeTag(item)}/${x}/${y}/${z}`;

const byPlace = Order.combine(
  Order.mapInput(Order.String, (herb: LootPlacement) => herb.layer),
  Order.mapInput(Order.Number, (herb: LootPlacement) => herb.chunk),
);

interface Row {
  readonly herb: LootPlacement;
  readonly item: string;
  readonly table: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tag: string;
  /** The IdTags of the herbs left out as repeats of this one. */
  readonly also: Array<string>;
}

const byKindAndPosition: Order.Order<Row> = Order.combineAll([
  Order.mapInput(Order.String, (row: Row) => row.item),
  Order.mapInput(Order.Number, (row: Row) => row.x),
  Order.mapInput(Order.Number, (row: Row) => row.y),
  Order.mapInput(Order.Number, (row: Row) => row.z),
]);

const encodeHerbs = Schema.encodeSync(HerbsFile);
const decodeHerbs = Schema.decodeSync(HerbsFile);
type HerbKindJson = typeof HerbKind.Encoded;

/** What the herb stage wrote for one region. */
export interface RegionHerbs {
  /** `herbs.<hash>.json`, in the region's folder. */
  readonly file: string;
  /** The loot tables the herbs draw from. */
  readonly tables: ReadonlySet<string>;
  /** True when the region holds at least one herb kind. */
  readonly hasHerbs: boolean;
}

/**
 * The herb stage of a region, the rules of `docs/data-sources.md`, section Herbs: each herb
 * of `herbs` is of the kind of the first item of the first table its template names. In layer
 * path and chunk order, a herb in a layer group hidden at start, a herb whose table no loot
 * file defines or is empty, a herb with the GUID of one before it, and a herb of the kind and
 * place of one before it (within `HERB_REPEAT_METRES`) are left out. Each row's entity IdTag is
 * `tags`; the IdTag of a herb left out as a place repeat goes to `alsoTags` under the row it repeats.
 * Writes `herbs.<hash>.json` into `regionDir` in the layout of `HerbsFile`, each herb's floor
 * of `interiors` (`floorLocator`), adds the region's `herbs` coverage row and returns the file name.
 * `withoutPosition` herbs were passed over for having no stored position.
 */
export function buildHerbs(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  herbs: ReadonlyArray<LootPlacement>,
  withoutPosition: number,
  interiors: Pick<RegionInteriors, "index" | "floorAt"> | undefined,
  loot: LootIndex,
): RegionHerbs {
  const { coverage } = context;
  const unknown = new Map<string, number>();
  const skipped = { hidden: 0, unknown: 0, empty: 0, guid: 0, place: 0 };
  const guids = new Set<string>();
  const places = createNearIndex(HERB_REPEAT_METRES);
  const kept: Array<Row> = [];
  const keptAt = new Map<WorldPosition, Row>();
  for (const herb of herbs.toSorted(byPlace)) {
    if (herb.hiddenAtStart) {
      skipped.hidden++;
      continue;
    }
    const name = herb.template.params[0]?.tables[0]?.table ?? "";
    const table = loot.tables.get(name);
    if (table === undefined) {
      skipped.unknown++;
      unknown.set(name, (unknown.get(name) ?? 0) + 1);
      continue;
    }
    const item = table.entries[0]?.item;
    if (item === undefined) {
      skipped.empty++;
      continue;
    }
    if (herb.guid !== "" && guids.has(herb.guid)) {
      skipped.guid++;
      continue;
    }
    guids.add(herb.guid);
    const { position } = herb;
    const x = centimetres(position.x);
    const y = centimetres(position.y);
    const z = centimetres(position.z);
    const repeated = places.firstNear(item, position);
    if (repeated !== undefined) {
      skipped.place++;
      if (herb.idTag !== "") {
        keptAt.get(repeated)?.also.push(herb.idTag);
      }
      continue;
    }
    places.add(item, position);
    const row: Row = { herb, item, table: name, x, y, z, tag: herb.idTag, also: [] };
    keptAt.set(position, row);
    kept.push(row);
  }
  for (const [name, count] of unknown) {
    coverage.unresolved({
      kind: "herb-loot-table",
      reference: `${region.id}: ${name}`,
      reason: `in no loot file; herbs: ${count}`,
    });
  }

  const rows = kept.toSorted(byKindAndPosition);
  const kinds = new Map<string, { tables: Set<string>; templates: Set<string>; count: number }>();
  for (const { herb, item, table } of rows) {
    const kind = kinds.get(item) ?? { tables: new Set(), templates: new Set(), count: 0 };
    kind.tables.add(table);
    kind.templates.add(herb.template.path);
    kind.count++;
    kinds.set(item, kind);
  }
  const kindRows = [...kinds].map(([item, kind]): HerbKindJson => {
    const key = loot.items.get(item)?.nameKey;
    const nameStringId = key === undefined || key === "" ? undefined : context.useKey(key);
    return {
      item,
      ...(nameStringId === undefined ? {} : { nameStringId }),
      tables: [...kind.tables].toSorted(Order.String),
      templates: [...kind.templates].toSorted(Order.String),
      count: kind.count,
    };
  });

  const floorOf = floorLocator(interiors);
  const placed = rows.map((row) => floorOf(row.herb.position));
  const floorKeys = [
    ...new Set(placed.flatMap((at) => (at === undefined ? [] : [`${at.interior}\n${at.floor}`]))),
  ].toSorted(Order.String);
  const floorIndex = new Map(floorKeys.map((key, index) => [key, index]));
  const file = decodeHerbs({
    region: region.id,
    kinds: kindRows,
    floors: floorKeys.map((key) => {
      const [interior = "", floor = ""] = key.split("\n");
      return { interior, floor };
    }),
    points: {
      x: rows.map((row) => row.x),
      y: rows.map((row) => row.y),
      z: rows.map((row) => row.z),
    },
    inside: placed.flatMap((at, row) => {
      const index = at === undefined ? undefined : floorIndex.get(`${at.interior}\n${at.floor}`);
      return index === undefined ? [] : [[row, index] as const];
    }),
    tags: rows.map((row) => row.tag),
    alsoTags: rows.flatMap((row, at) => row.also.map((tag) => [at, tag] as const)),
  });
  coverage.source({
    family: "herbs",
    region: region.id,
    found: herbs.length + withoutPosition,
    emitted: rows.length,
    skipped: [
      { reason: "no-position", count: withoutPosition },
      { reason: "layer group hidden at start", count: skipped.hidden },
      { reason: "loot table in no loot file", count: skipped.unknown },
      { reason: "loot table without entries", count: skipped.empty },
      { reason: "repeats a herb of the same GUID", count: skipped.guid },
      { reason: `repeats a herb of its kind within ${HERB_REPEAT_METRES} m`, count: skipped.place },
    ],
  });
  return {
    file: writeHashed(regionDir, "herbs", "json", stableJson(encodeHerbs(file))),
    tables: new Set(kept.map(({ table }) => table)),
    hasHerbs: kindRows.length > 0,
  };
}
