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
import { readJson } from "../read-json.ts";

/** The raw and gzip sizes of `file`, in bytes. */
const sizes = (file: string) => ({
  raw: statSync(file).size,
  gzip: gzipSync(readFileSync(file)).length,
});

function tally(values: ReadonlyArray<string>): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([, a], [, b]) => b - a));
}

/**
 * The counts of `docs/data-sources.md`, sections Loot definitions, Container loot and Herbs,
 * from the extraction in `out`: the loot file's tables, items and odds, and per region the
 * herbs by kind, the containers by kind, notable rule, badge and flag, and each file's size.
 */
export function lootCounts(out: string) {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")));
  const coverage = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, atlas.coverage)));
  const lootPath = atlas.loot === undefined ? undefined : join(out, atlas.loot);
  const loot =
    lootPath === undefined ? undefined : Schema.decodeUnknownSync(LootFile)(readJson(lootPath));
  const entries = loot?.tables.flatMap((table) => table.entries) ?? [];
  const regions = atlas.regions.map((region) => {
    const manifestFile = join(out, region.manifest);
    const regionDir = dirname(manifestFile);
    const { files } = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestFile));
    const herbsFile = files.herbs === undefined ? undefined : join(regionDir, files.herbs);
    const herbs =
      herbsFile === undefined
        ? undefined
        : Schema.decodeUnknownSync(HerbsFile)(readJson(herbsFile));
    const containersFile =
      files.containers === undefined ? undefined : join(regionDir, files.containers);
    const containers =
      containersFile === undefined
        ? undefined
        : Schema.decodeUnknownSync(ContainersFile)(readJson(containersFile));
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
