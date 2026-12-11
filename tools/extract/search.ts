import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import {
  BestiaryFile,
  ContainersFile,
  FeaturesFile,
  GwentFile,
  HerbsFile,
  ItemDetailsFile,
  LootFile,
  MerchantsFile,
  MonstersFile,
  QuestIndex,
  type RegionId,
  type RegionManifest,
  SearchFile,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { stableJson } from "./json.ts";
import type { ExtractContext } from "./run.ts";
import { searchIndex } from "./search-index.ts";

const encodeSearch = Schema.encodeSync(SearchFile);

export const readJson = <S extends Schema.ConstraintDecoder<unknown>>(
  path: string,
  schema: S,
): S["Type"] => Schema.decodeSync(Schema.fromJsonString(schema))(readFileSync(path, "utf8"));

/** A region of this run: its ID, its folder and the files its manifest names. */
export interface WrittenRegion {
  readonly id: RegionId;
  readonly dir: string;
  readonly files: RegionManifest["files"];
}

/**
 * Writes the `searchIndex` of the files this run wrote as `search.<hash>.json` into the data
 * folder and returns the file name. It reads them back through their schemas, so the index is
 * built from exactly what ships.
 */
export function buildSearch(
  context: Pick<ExtractContext, "dataDir">,
  regions: ReadonlyArray<WrittenRegion>,
  loot: string | undefined,
  gwent: string | undefined,
  bestiary?: string,
): string {
  const optional = <S extends Schema.ConstraintDecoder<unknown>>(
    dir: string,
    file: string | undefined,
    schema: S,
  ): S["Type"] | undefined => (file === undefined ? undefined : readJson(join(dir, file), schema));
  const lootFile = optional(context.dataDir, loot, LootFile);
  // Shard paths are relative to atlas.json, one folder above the data folder.
  const details = (lootFile?.details ?? []).map((path) =>
    readJson(join(context.dataDir, "..", path), ItemDetailsFile),
  );
  const index = searchIndex({
    regions: regions.map(({ id, dir, files }) => ({
      id,
      features: readJson(join(dir, files.features), FeaturesFile).features,
      quests: optional(dir, files.quests, QuestIndex),
      merchants: optional(dir, files.merchants, MerchantsFile),
      featured: optional(dir, files.featuredContainers, ContainersFile),
      containers: optional(dir, files.containers, ContainersFile),
      herbs: optional(dir, files.herbs, HerbsFile),
      monsters: optional(dir, files.monsters, MonstersFile),
    })),
    loot: lootFile,
    gwent: optional(context.dataDir, gwent, GwentFile),
    details,
    bestiary: optional(context.dataDir, bestiary, BestiaryFile),
  });
  return writeHashed(context.dataDir, "search", "json", stableJson(encodeSearch(index)));
}
