// The bestiary journals: entries, families, paragraphs, weaknesses and the contracts that name
// them (docs/data-sources.md, Bestiary), and the writers of the bestiary and monsters files.
import { Order, Schema } from "effect";
import {
  type BestiaryEntry,
  BestiaryFile,
  BestiaryId,
  type BestiarySign,
  type BestiaryWeakness,
  type Expansion,
  ItemId,
  LootTableId,
  MonstersFile,
  type MonsterSpawn,
  QuestId,
  type RegionId,
  type StringId,
} from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import type { BestiaryArt } from "./bestiary-art.ts";
import type { KillRules } from "./bestiary-rule.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { stableJson } from "./json.ts";
import type { MonsterTemplateScan } from "./monster-templates.ts";
import { type EntryTemplate, entryTraits, traitLabels } from "./monster-traits.ts";
import type { Placement } from "./monsters.ts";
import type { ExtractContext } from "./run.ts";
import { chunkFields } from "./stored-fields.ts";

const encodeBestiary = Schema.encodeSync(BestiaryFile);
const decodeBestiaryId = Schema.decodeSync(BestiaryId);
const decodeItemId = Schema.decodeSync(ItemId);
const decodeTable = Schema.decodeSync(LootTableId);
const decodeQuestId = Schema.decodeSync(QuestId);
const encodeMonsters = Schema.encodeSync(MonstersFile);

export const BESTIARY_FOLDER = /(?:^|\/)journal\/bestiary\//;
const CREATURE = "CJournalCreature";
const FAMILY = "CJournalCreatureGroup";
const VIRTUAL_FAMILY = "CJournalCreatureVirtualGroup";
const PARAGRAPH_GROUP = "CJournalCreatureDescriptionGroup";
const PARAGRAPH = "CJournalCreatureDescriptionEntry";

export interface BestiaryParagraphDraft {
  readonly stringId: number;
  readonly guid: string;
}

export interface BestiaryCreature {
  readonly guid: string;
  readonly tag: string;
  readonly bundle: string;
  readonly depotPath: string;
  readonly contentHash: string;
  readonly nameStringId: number | undefined;
  readonly image: string | undefined;
  readonly template: string | undefined;
  // `itemsUsedAgainstCreature` as stored, trimmed.
  readonly weaknesses: ReadonlyArray<string>;
  // In the journal's index order.
  readonly paragraphs: ReadonlyArray<BestiaryParagraphDraft>;
  // The family's script tag; absent for a creature whose parent no journal holds.
  readonly family: string | undefined;
  readonly expansion: Expansion;
}

// A creature the atlas ships: in a family, and any name it stores has English text. A cut entry
// such as `bigbadwolf.journal` names a string no table holds, and nothing unlocks it.
export const shipsCreature = (
  creature: BestiaryCreature,
  english: ReadonlyMap<number, string>,
): boolean =>
  creature.family !== undefined &&
  (creature.nameStringId === undefined || (english.get(creature.nameStringId) ?? "").trim() !== "");

export interface BestiaryFamilyDraft {
  readonly tag: string;
  readonly nameStringId: number | undefined;
  // The journal's stored sibling order (an editor key such as 0x7FFFFFFF), which sorts the families.
  readonly order: number;
}

export interface BestiarySources {
  // Every creature, in path order; those without a family are left out of the shipped file.
  readonly creatures: ReadonlyArray<BestiaryCreature>;
  // By script tag; a family two journals hold (the base game's and `dlc3`'s) is one.
  readonly families: ReadonlyMap<string, BestiaryFamilyDraft>;
  // The creature a journal file holds, by its depot path in lower case.
  readonly byJournal: ReadonlyMap<string, string>;
  // The quest journals that name each creature (`huntingQuestPath`, `monsterShortcut`).
  readonly contracts: ReadonlyMap<string, ReadonlySet<string>>;
  // The quest journals' GUIDs a contract names, to their title string IDs.
  readonly questTitles: ReadonlyMap<string, number | undefined>;
  // The same GUIDs to their journals' depot paths.
  readonly questJournals: ReadonlyMap<string, string>;
}

// The add-on a journal's folder belongs to; `dlc3` and the other free add-ons are the base game.
export function expansionOf(depotPath: string): Expansion {
  if (depotPath.startsWith("dlc/bob/")) return "blood-and-wine";
  if (depotPath.startsWith("dlc/ep1/")) return "hearts-of-stone";
  return "base";
}

const rootEntry = (resource: Resource): Cr2wChunk | undefined => {
  const root = resource.chunks[0];
  if (root?.className !== "CJournalResource") return undefined;
  const at = chunkFields(resource, root).chunk("entry");
  return at === undefined ? undefined : resource.chunks[at];
};

const childrenOf = (resource: Resource, chunk: Cr2wChunk, className: string) =>
  chunkFields(resource, chunk)
    .chunks("children")
    .flatMap((at) => {
      const child = resource.chunks[at];
      return child?.className === className ? [child] : [];
    });

const stringIdOf = (resource: Resource, chunk: Cr2wChunk, field: string): number | undefined => {
  const id = chunkFields(resource, chunk).struct(field)?.number("stringId");
  return id === undefined || id === 0 ? undefined : id;
};

// The GUID at the end of a `CJournalPath` chain: the entry the path names.
function pathTarget(resource: Resource, at: number | undefined): string | undefined {
  let target: string | undefined;
  for (let depth = 0; at !== undefined && depth < 8; depth++) {
    const chunk = resource.chunks[at];
    if (chunk?.className !== "CJournalPath") break;
    const fields = chunkFields(resource, chunk);
    target = fields.string("guid") ?? target;
    at = fields.chunk("child");
  }
  return target;
}

interface Pending {
  readonly creature: Omit<BestiaryCreature, "family">;
  readonly parent: string | undefined;
}

// Every bestiary journal of `game`, and every quest journal's link to one.
export function readBestiary(game: Game): BestiarySources {
  const pending: Array<Pending> = [];
  const familyByGuid = new Map<string, BestiaryFamilyDraft>();
  // A virtual group's GUID to the depot path of the base family journal it links.
  const virtual = new Map<string, string>();
  const familyByJournal = new Map<string, string>();
  const contracts = new Map<string, Set<string>>();
  const questTitles = new Map<string, number | undefined>();
  const questJournals = new Map<string, string>();
  for (const { bundle, entry } of game.list(".journal")) {
    const path = entry.path;
    const bytes = game.read(path);
    const resource = parseResource(bytes, path);
    const root = rootEntry(resource);
    if (root === undefined) continue;
    const fields = chunkFields(resource, root);
    if (!BESTIARY_FOLDER.test(path)) {
      if (root.className !== "CJournalQuest") continue;
      const quest = fields.required("guid", fields.string);
      for (const chunk of resource.chunks) {
        for (const field of ["huntingQuestPath", "monsterShortcut"]) {
          const target = pathTarget(resource, chunkFields(resource, chunk).chunk(field));
          if (target === undefined) continue;
          contracts.set(target, (contracts.get(target) ?? new Set()).add(quest));
          questTitles.set(quest, stringIdOf(resource, root, "title"));
          questJournals.set(quest, path);
        }
      }
      continue;
    }
    const guid = fields.required("guid", fields.string);
    const tag = fields.string("uniqueScriptIdentifier") ?? fields.string("baseName") ?? "";
    if (root.className === FAMILY) {
      familyByGuid.set(guid, {
        tag,
        nameStringId: stringIdOf(resource, root, "name"),
        order: fields.finite("order") ?? 0,
      });
      familyByJournal.set(path, guid);
    } else if (root.className === VIRTUAL_FAMILY) {
      const linked = fields.string("linkedObjectPath");
      if (linked !== undefined) virtual.set(guid, linked.replaceAll("\\", "/").toLowerCase());
    } else if (root.className === CREATURE) {
      const paragraphs = childrenOf(resource, root, PARAGRAPH_GROUP)
        .flatMap((group) => childrenOf(resource, group, PARAGRAPH))
        .map((chunk) => {
          const paragraph = chunkFields(resource, chunk);
          return {
            index: paragraph.finite("index") ?? 0,
            stringId: stringIdOf(resource, chunk, "description"),
            guid: paragraph.required("guid", paragraph.string),
          };
        })
        .toSorted(Order.mapInput(Order.Number, ({ index }) => index))
        .flatMap(({ stringId, guid: id }) =>
          stringId === undefined ? [] : [{ stringId, guid: id }],
        );
      pending.push({
        creature: {
          guid,
          tag,
          bundle,
          depotPath: path,
          contentHash: contentHash(bytes),
          nameStringId: stringIdOf(resource, root, "name"),
          image: fields.string("image") || undefined,
          template: fields.importPath("entityTemplate"),
          weaknesses: (fields.strings("itemsUsedAgainstCreature") ?? [])
            .map((name) => name.trim())
            .filter((name) => name !== ""),
          paragraphs,
          expansion: expansionOf(path),
        },
        // The menu groups by `GetLinkedParentGUID()` (glossaryBestiaryMenu.ws).
        parent: fields.string("linkedParentGuid") ?? fields.string("parentGuid"),
      });
    }
  }
  const familyOf = (parent: string | undefined): BestiaryFamilyDraft | undefined => {
    if (parent === undefined) return undefined;
    const direct = familyByGuid.get(parent);
    if (direct !== undefined) return direct;
    const linked = virtual.get(parent);
    const guid = linked === undefined ? undefined : familyByJournal.get(linked);
    return guid === undefined ? undefined : familyByGuid.get(guid);
  };
  const families = new Map<string, BestiaryFamilyDraft>();
  // Path order: the base game's copy of a family names it.
  for (const family of familyByGuid.values()) {
    if (!families.has(family.tag)) families.set(family.tag, family);
  }
  const creatures = pending.map(({ creature, parent }) => ({
    ...creature,
    family: familyOf(parent)?.tag,
  }));
  return {
    creatures,
    families,
    byJournal: new Map(creatures.map((creature) => [creature.depotPath, creature.guid])),
    contracts,
    questTitles,
    questJournals,
  };
}

// The menu labels a sign by the localisation key of its name (`glossaryBestiaryMenu.ws`, `TryGetSignData`).
const SIGNS: ReadonlyArray<BestiarySign> = ["Aard", "Axii", "Igni", "Quen", "Yrden"];
const isSign = (name: string): name is BestiarySign => SIGNS.some((sign) => sign === name);

export interface BestiaryInputs {
  readonly sources: BestiarySources;
  readonly english: ReadonlyMap<number, string>;
  readonly rules: KillRules;
  readonly templates: MonsterTemplateScan;
  readonly art: ReadonlyMap<string, BestiaryArt>;
  // The loot file's tables and the items it defines, by name.
  readonly tables: ReadonlySet<string>;
  readonly items: ReadonlySet<string>;
  readonly regions?: ReadonlyMap<string, BestiaryEntry["regions"]>;
  // The templates the map's spawns place, for the level ranges and the traits.
  readonly placements?: ReadonlyArray<Placement>;
  readonly carried?: (item: string) => ItemId | undefined;
  readonly oil?: (bonus: string) => ItemId | undefined;
}

// The shipped bestiary: the entries a family holds, names marked for the strings file and
// descriptions for `markDescription`'s. Adds the bestiary's coverage rows.
export function buildBestiary(
  context: Pick<ExtractContext, "useString" | "useKey" | "coverage">,
  inputs: BestiaryInputs,
  markDescription: (id: number) => StringId | undefined,
): BestiaryFile {
  const { sources, rules, templates, art, tables, items } = inputs;
  const shippedTables = (names: ReadonlySet<string> | undefined) =>
    [...(names ?? [])]
      .filter((table) => tables.has(table))
      .toSorted(Order.String)
      .map((table) => decodeTable(table));
  const { coverage } = context;
  const shipped = sources.creatures.filter((creature) => shipsCreature(creature, inputs.english));
  const familyless = sources.creatures.filter(({ family }) => family === undefined).length;
  const familyTags = [...new Set(shipped.flatMap(({ family }) => family ?? []))].toSorted(
    Order.mapInput(Order.Number, (tag) => sources.families.get(tag)?.order ?? 0),
  );
  const familyIndex = new Map(familyTags.map((tag, at) => [tag, at]));
  const placements = inputs.placements ?? [];
  const levels = levelRanges(templates, placements);
  const placed = new Map<string, Array<number | undefined>>();
  for (const { template, bonuses } of placements) {
    placed.set(template, [...(placed.get(template) ?? []), bonuses]);
  }
  const byEntry = new Map<string, Array<EntryTemplate>>();
  for (const [path, joined] of templates.joins) {
    byEntry.set(joined.entry, [
      ...(byEntry.get(joined.entry) ?? []),
      { path, traits: joined.traits, bonuses: joined.bonusesWith(undefined) },
    ]);
  }
  const traitsOf = (entry: string) =>
    entryTraits(
      byEntry.get(entry) ?? [],
      (path) => placed.get(path) ?? [],
      inputs.carried ?? (() => undefined),
      inputs.oil ?? (() => undefined),
    );
  const quests = new Set<string>();
  // A contract links only a quest the journal can name: the game's debug journals
  // `biddebugquest` and `biddebugquest2` hunt Katakans and Werewolves under titles no table holds.
  const untitled = new Set<string>();
  const titled = (quest: string): boolean => {
    const title = sources.questTitles.get(quest);
    if (title !== undefined && (inputs.english.get(title) ?? "").trim() !== "") return true;
    if (!untitled.has(quest)) {
      untitled.add(quest);
      coverage.unresolved({
        kind: "bestiary-quest",
        reference: sources.questJournals.get(quest) ?? quest,
        reason:
          title === undefined
            ? "the journal stores no title"
            : `its title, string ${title}, has no English text`,
      });
    }
    return false;
  };
  const entries = shipped.map((creature): BestiaryEntry => {
    const nameStringId =
      creature.nameStringId === undefined ? undefined : context.useString(creature.nameStringId);
    const weaknesses = creature.weaknesses.flatMap((name): ReadonlyArray<BestiaryWeakness> => {
      if (isSign(name)) {
        // The table stores keys in lower case; `GetLocStringByKeyExt` ignores case.
        const labelStringId = context.useKey(name.toLowerCase());
        return [
          { _tag: "Sign", sign: name, ...(labelStringId === undefined ? {} : { labelStringId }) },
        ];
      }
      if (items.has(name)) return [{ _tag: "Item", item: decodeItemId(name) }];
      coverage.unresolved({
        kind: "bestiary-weakness",
        reference: creature.tag,
        reason: `${name} is no item the loot file defines`,
      });
      return [];
    });
    // A paragraph or name without English text is left out and listed, never shipped empty.
    const descriptions = creature.paragraphs.flatMap(({ stringId, guid }) => {
      const id = markDescription(stringId);
      if (id !== undefined) return [{ stringId: id, guid }];
      coverage.unresolved({
        kind: "bestiary-paragraph",
        reference: creature.tag,
        reason: `paragraph ${guid} names string ${stringId}, which has no English text`,
      });
      return [];
    });
    if (nameStringId === undefined) {
      coverage.unresolved({
        kind: "bestiary-name",
        reference: creature.tag,
        reason:
          creature.nameStringId === undefined
            ? "the journal stores no name"
            : `string ${creature.nameStringId} has no English text`,
      });
    }
    const contracts = [...(sources.contracts.get(creature.guid) ?? [])]
      .filter(titled)
      .toSorted(Order.String);
    for (const quest of contracts) quests.add(quest);
    const { icon, picture } = art.get(creature.guid) ?? { icon: undefined, picture: undefined };
    const family = creature.family === undefined ? undefined : familyIndex.get(creature.family);
    const uncertainDrops = shippedTables(templates.uncertain.get(creature.guid));
    const range = levels.get(creature.guid);
    return {
      id: decodeBestiaryId(creature.guid),
      tag: creature.tag,
      ...(nameStringId === undefined ? {} : { nameStringId }),
      ...(family === undefined ? {} : { family }),
      ...(icon === undefined ? {} : { icon }),
      ...(picture === undefined ? {} : { picture }),
      weaknesses,
      descriptions,
      drops: shippedTables(templates.drops.get(creature.guid)),
      ...(uncertainDrops.length === 0 ? {} : { uncertainDrops }),
      quests: contracts.map((quest) => decodeQuestId(quest)),
      expansion: creature.expansion,
      ...(range === undefined ? {} : { levels: range }),
      ...traitsOf(creature.guid),
      regions: inputs.regions?.get(creature.guid) ?? [],
      source: {
        bundle: creature.bundle,
        depotPath: creature.depotPath,
        recordIndex: 0,
        contentHash: creature.contentHash,
      },
    };
  });
  coverage.source({
    family: "bestiary-entries",
    found: sources.creatures.length,
    emitted: entries.length,
    skipped: [
      { reason: "no family", count: familyless },
      ...(entries.length + familyless < sources.creatures.length
        ? [
            {
              reason: "name without text",
              count: sources.creatures.length - familyless - entries.length,
            },
          ]
        : []),
    ],
  });
  const activating = rules.rules.filter(({ alias }) => alias !== undefined);
  const resolved = activating.filter(({ alias }) => {
    const path = alias === undefined ? undefined : rules.aliases.get(alias);
    return path !== undefined && sources.byJournal.has(path);
  });
  coverage.source({
    family: "bestiary-rules",
    found: activating.length,
    emitted: resolved.length,
    skipped: [
      { reason: "alias names no bestiary journal", count: activating.length - resolved.length },
    ],
  });
  const joins = [...templates.joins];
  coverage.source({
    family: "monster-templates",
    found: templates.read,
    emitted: joins.length,
    skipped: [{ reason: "no entry by the kill rule", count: templates.read - joins.length }],
  });
  for (const [path, join] of joins) {
    if (join.ruleEntry === undefined) continue;
    coverage.unresolved({
      kind: "monster-template",
      reference: path,
      reason: `the rule gives ${join.ruleEntry}; the entry's own template wins`,
    });
  }
  return {
    families: familyTags.map((tag) => {
      const nameStringId = sources.families.get(tag)?.nameStringId;
      const id = nameStringId === undefined ? undefined : context.useString(nameStringId);
      return { id: tag, ...(id === undefined ? {} : { nameStringId: id }) };
    }),
    entries,
    quests: [...quests].toSorted(Order.String).map((quest) => {
      const title = sources.questTitles.get(quest);
      const titleStringId = title === undefined ? undefined : context.useString(title);
      return {
        id: decodeQuestId(quest),
        ...(titleStringId === undefined ? {} : { titleStringId }),
      };
    }),
    labels: traitLabels((key) => context.useKey(key)),
  };
}

// Prefer encounter levels so unplaced templates cannot widen the range (docs/data-sources.md, Level).
function levelRanges(
  templates: Pick<MonsterTemplateScan, "joins">,
  placements: ReadonlyArray<Placement>,
): ReadonlyMap<string, { readonly min: number; readonly max: number }> {
  const levels = new Map<string, { readonly min: number; readonly max: number }>();
  const add = (entry: string, level: number) => {
    const previous = levels.get(entry);
    levels.set(entry, {
      min: Math.min(level, previous?.min ?? level),
      max: Math.max(level, previous?.max ?? level),
    });
  };
  for (const { entry, level } of placements.filter(({ encounter }) => encounter)) {
    if (level !== undefined) add(entry, level);
  }
  const encountered = new Set(levels.keys());
  for (const { entry, level } of placements) {
    if (level !== undefined && !encountered.has(entry)) add(entry, level);
  }
  const spawned = new Set(levels.keys());
  for (const joined of templates.joins.values()) {
    // A level the quest sets at run time is unknown here.
    if (joined.level === undefined || spawned.has(joined.entry)) continue;
    add(joined.entry, Math.max(0, Math.round(joined.level - joined.levelFakeAddon)));
  }
  return levels;
}

// The entry GUID each entry's own `entityTemplate` names, by template path.
export const entriesByTemplate = (sources: BestiarySources): ReadonlyMap<string, string> =>
  new Map(
    sources.creatures.flatMap(({ template, guid }) =>
      template === undefined ? [] : [[template, guid] as const],
    ),
  );

// The bestiary file in `dataDir`; its name relative to `dataDir`.
export function writeBestiary(dataDir: string, file: BestiaryFile): string {
  return writeHashed(dataDir, "bestiary", "json", stableJson(encodeBestiary(file)));
}

// A region's spawns; its name relative to `regionDir`.
export function writeMonsters(
  region: RegionId,
  regionDir: string,
  spawns: ReadonlyArray<MonsterSpawn>,
): string {
  return writeHashed(regionDir, "monsters", "json", stableJson(encodeMonsters({ region, spawns })));
}
