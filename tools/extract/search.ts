import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Equal, Schema } from "effect";
import { armorClasses, type GearFacts, span } from "../../src/data/gear.ts";
import { gearFacts } from "./item-levels.ts";
import type { LootIndex } from "./loot.ts";
import type { CoverageCollector } from "./report.ts";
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
  type SearchItem,
  type StringId,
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

export function withGear(
  items: ReadonlyArray<SearchItem>,
  names: ReadonlyMap<StringId, ReadonlySet<string>>,
  loot: LootIndex,
  coverage: CoverageCollector,
): ReadonlyArray<SearchItem> {
  let disagreements = 0;
  let multiple = 0;
  let untagged = 0;
  const tags = { light: "LightArmor", medium: "MediumArmor", heavy: "HeavyArmor" };
  const rows = items.map((item) => {
    const definitions = [...(names.get(item.nameStringId) ?? [])].flatMap((id) => {
      const draft = loot.items.get(id);
      if (
        !draft?.definition ||
        draft.category !== item.category ||
        draft.definition.tags.includes("SecondaryWeapon")
      )
        return [];
      const facts = gearFacts(
        draft.category,
        draft.quality ?? item.quality ?? 0,
        draft.definition,
        loot.abilities,
      );
      if (!facts) return [];
      const classes = armorClasses.filter((c) => draft.definition?.tags.includes(tags[c]));
      if (facts.stat === "armor" && !classes.length) untagged++;
      if (classes.length > 1) multiple++;
      return [{ facts, quality: draft.quality, armorClass: classes[0] }];
    });
    const first = definitions[0];
    if (!first) return item;
    const sameClass = definitions.every((d) => d.armorClass === first.armorClass);
    const sameFacts = definitions.every(
      (d) => d.quality === first.quality && Equal.equals(d.facts, first.facts),
    );
    if (!sameFacts || !sameClass) disagreements++;
    const fixed = definitions.flatMap((d) => d.facts.fixed ?? []);
    const gear: GearFacts = {
      stat: first.facts.stat,
      ...(sameClass && first.armorClass ? { class: first.armorClass } : {}),
      ...(fixed.length === definitions.length ? { fixed: span(fixed) } : {}),
      ...(sameFacts
        ? first.facts
        : {
            variants: definitions.map(({ facts, quality }) => ({
              ...facts,
              ...(quality === undefined ? {} : { quality }),
            })),
          }),
    };
    return { ...item, gear };
  });
  const count = (family: string, found: number) =>
    coverage.source({ family, found, emitted: found });
  count("gear", rows.filter((row) => row.gear).length);
  for (const c of armorClasses)
    count(`gear-${c}`, rows.filter((row) => row.gear?.class === c).length);
  count("gear-disagreements", disagreements);
  count("gear-multiple-tags", multiple);
  count("gear-untagged", untagged);
  return rows;
}

export function buildSearch(
  context: Pick<ExtractContext, "dataDir" | "coverage">,
  regions: ReadonlyArray<WrittenRegion>,
  loot: string | undefined,
  gwent: string | undefined,
  definitions: LootIndex,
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
  const names = new Map<StringId, Set<string>>();
  const note = (name: StringId | undefined, id: string) => {
    if (name === undefined) return;
    const known = names.get(name) ?? new Set<string>();
    known.add(id);
    names.set(name, known);
  };
  for (const item of lootFile?.items ?? []) note(item.nameStringId, item.id);
  for (const file of details)
    for (const detail of file.items) {
      const crafted = detail.craft?.crafted;
      if (crafted) note(crafted.nameStringId, crafted.item);
    }
  const items = withGear(index.items, names, definitions, context.coverage);
  return writeHashed(
    context.dataDir,
    "search",
    "json",
    stableJson(encodeSearch({ ...index, items })),
  );
}
