import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { Schema } from "effect";
import {
  AtlasEntry,
  ContainersFile,
  CoverageReport,
  HerbsFile,
  LootFile,
  RegionManifest,
} from "../../src/data/schema.ts";

/** The raw and gzip sizes of `file`, in bytes. */
const sizes = (file: string) => ({
  raw: statSync(file).size,
  gzip: gzipSync(readFileSync(file)).length,
});

const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

/** How many of `values` there are of each value, most first. */
const tally = (values: ReadonlyArray<string>): Record<string, number> =>
  Object.fromEntries(
    [
      ...values.reduce(
        (counts, value) => counts.set(value, (counts.get(value) ?? 0) + 1),
        new Map<string, number>(),
      ),
    ].toSorted(([, a], [, b]) => b - a),
  );

/**
 * The counts of `docs/data-sources.md`, sections Loot definitions, Container loot and Herbs,
 * from the extraction in `out`: the loot file's tables, items and odds, and per region the
 * herbs by kind, the containers by kind, notable rule, badge and flag, and each file's size.
 */
export function lootCounts(out: string) {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(read(join(out, "atlas.json")));
  const coverage = Schema.decodeUnknownSync(CoverageReport)(read(join(out, atlas.coverage)));
  const lootPath = atlas.loot === undefined ? undefined : join(out, atlas.loot);
  const loot =
    lootPath === undefined ? undefined : Schema.decodeUnknownSync(LootFile)(read(lootPath));
  const entries = loot?.tables.flatMap((table) => table.entries) ?? [];
  const regions = atlas.regions.map((region) => {
    const manifestFile = join(out, region.manifest);
    const regionDir = dirname(manifestFile);
    const { files } = Schema.decodeUnknownSync(RegionManifest)(read(manifestFile));
    const herbsFile = files.herbs === undefined ? undefined : join(regionDir, files.herbs);
    const herbs =
      herbsFile === undefined ? undefined : Schema.decodeUnknownSync(HerbsFile)(read(herbsFile));
    const containersFile =
      files.containers === undefined ? undefined : join(regionDir, files.containers);
    const containers =
      containersFile === undefined
        ? undefined
        : Schema.decodeUnknownSync(ContainersFile)(read(containersFile));
    const featuredFile =
      files.featuredContainers === undefined
        ? undefined
        : join(regionDir, files.featuredContainers);
    const rows = containers?.containers ?? [];
    return {
      region: region.id,
      herbs:
        herbs === undefined
          ? undefined
          : {
              points: herbs.points.x.length,
              kinds: herbs.kinds.length,
              inside: herbs.inside.length,
              byKind: Object.fromEntries(herbs.kinds.map((kind) => [kind.item, kind.count])),
              size: herbsFile === undefined ? undefined : sizes(herbsFile),
            },
      containers:
        containers === undefined
          ? undefined
          : {
              total: rows.length,
              byKind: tally(rows.map((row) => row.kind)),
              notable: rows.filter((row) => row.notable !== undefined).length,
              byRule: tally(rows.flatMap((row) => row.notable?.map((rule) => rule._tag) ?? [])),
              badges: tally(rows.flatMap((row) => row.badges ?? [])),
              flags: tally(rows.flatMap((row) => row.flags ?? [])),
              pinned: rows.filter((row) => row.pins !== undefined).length,
              inside: rows.filter((row) => row.floor !== undefined).length,
              size: containersFile === undefined ? undefined : sizes(containersFile),
              featuredSize: featuredFile === undefined ? undefined : sizes(featuredFile),
            },
      coverage: coverage.sources.filter(
        (source) =>
          source.region === region.id &&
          (source.family === "herbs" || source.family === "containers"),
      ),
    };
  });
  return {
    loot:
      loot === undefined
        ? undefined
        : {
            tables: loot.tables.length,
            items: loot.items.length,
            named: loot.items.filter((item) => item.nameStringId !== undefined).length,
            entries: entries.length,
            odds: tally(entries.map((entry) => entry.odds._tag)),
            levelGated: entries.filter(
              (entry) => entry.minLevel !== undefined || entry.maxLevel !== undefined,
            ).length,
            withQuality: loot.items.filter((item) => item.quality !== undefined).length,
            quest: loot.items.filter((item) => item.quest).length,
            size: lootPath === undefined ? undefined : sizes(lootPath),
          },
    coverage: coverage.sources.filter(
      (source) => source.family === "loot-tables" || source.family === "items",
    ),
    unresolved: tally(
      coverage.unresolved
        .filter((row) =>
          [
            "loot-item",
            "item-name",
            "items-plus",
            "container-loot-table",
            "herb-loot-table",
          ].includes(row.kind),
        )
        .map((row) => row.kind),
    ),
    regions,
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string", default: "public" } } });
  console.log(JSON.stringify(lootCounts(values.out), null, 2));
}
