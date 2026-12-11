// Items a quest block puts on a tagged entity, joined to the one positioned container that carries
// the tag (docs/data-sources.md, Quest-placed items).
import { Order, Schema } from "effect";
import { type LootGiver, QuestId, type SourceFile } from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import type { Game } from "./game.ts";
import { FIXED_CONTAINER_CLASSES } from "./inventories.ts";
import {
  CONTAINER_LIKE,
  HERB_CLASS,
  type LootPlacement,
  type TaggedEntity,
} from "./loot-placements.ts";
import type { LootIndex, LootTableDraft } from "./loot.ts";
import type { TagGive } from "./quest-givers.ts";

export const PLACED_PREFIX = "placed ";
const NO_LEVEL = { min: 0, max: 0 };
const decodeQuestId = Schema.decodeSync(QuestId);

// Why a tag a quest puts items on draws no pin.
export type TagMiss = "no-entity" | "several-entities" | "not-a-container" | "no-template";

export interface QuestPlacements {
  readonly tables: ReadonlyArray<LootTableDraft>;
  readonly files: ReadonlyArray<SourceFile>;
  readonly givers: ReadonlyMap<string, LootGiver>;
  // The tables each joined placement gets, by the collector's own placement object.
  readonly placed: ReadonlyMap<LootPlacement, ReadonlyArray<string>>;
  // Joined tags by region, and the tags left in the catalogue by reason.
  readonly joined: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly missed: ReadonlyMap<string, TagMiss>;
}

const isContainer = (entity: TaggedEntity): boolean =>
  entity.className !== HERB_CLASS &&
  (entity.listed ||
    CONTAINER_LIKE.test(entity.className) ||
    FIXED_CONTAINER_CLASSES.has(entity.className));

// One table per tag and quest; a give several quests play is the table of all of them, which
// names no one quest. An item given twice keeps the larger quantity: the gives may be branches.
function tablesOf(
  tag: string,
  gives: ReadonlyArray<TagGive>,
  fileOf: (path: string) => number,
): ReadonlyArray<{ readonly table: LootTableDraft; readonly quest: string | undefined }> {
  const groups = new Map<string, Array<TagGive>>();
  for (const give of gives) {
    const key = give.quests.toSorted().join(",");
    groups.set(key, [...(groups.get(key) ?? []), give]);
  }
  const keys = [...groups.keys()].toSorted(Order.String);
  return keys.map((key, at) => {
    const group = groups.get(key) ?? [];
    const items = new Map<string, number>();
    for (const give of group)
      items.set(give.item, Math.max(items.get(give.item) ?? 0, give.quantity));
    const entries = [...items].map(([item, quantity]) => ({
      item,
      quantity: { min: quantity, max: quantity },
      level: NO_LEVEL,
      chance: undefined,
    }));
    const files = group.map((give) => give.file).toSorted(Order.String);
    const quests = key === "" ? [] : key.split(",");
    return {
      table: {
        name: `${PLACED_PREFIX}${tag}${at === 0 ? "" : `~${at + 1}`}`,
        file: fileOf(files[0] ?? ""),
        rolls: { min: entries.length, max: entries.length },
        level: NO_LEVEL,
        chance: undefined,
        entries,
        placed: true,
      },
      quest: quests.length === 1 ? quests[0] : undefined,
    };
  });
}

// Joins each tag of `byTag` to the one positioned entity of every region's `tagged` that carries it,
// when that entity is a container; any other tag stays in the catalogue, by reason.
export function joinQuestPlacements(
  game: Game,
  loot: LootIndex,
  byTag: ReadonlyMap<string, ReadonlyArray<TagGive>>,
  tagged: ReadonlyMap<string, ReadonlyMap<string, ReadonlyArray<TaggedEntity>>>,
): QuestPlacements {
  const files: Array<SourceFile> = [];
  const fileIndex = new Map<string, number>();
  const fileOf = (path: string): number => {
    const known = fileIndex.get(path);
    if (known !== undefined) return known;
    files.push({
      bundle: game.find(path)?.bundle ?? "",
      depotPath: path,
      contentHash: contentHash(game.read(path)),
    });
    fileIndex.set(path, loot.files.length + files.length - 1);
    return loot.files.length + files.length - 1;
  };
  const tables: Array<LootTableDraft> = [];
  const givers = new Map<string, LootGiver>();
  const placed = new Map<LootPlacement, Array<string>>();
  const joined = new Map<string, Array<string>>();
  const missed = new Map<string, TagMiss>();
  for (const [tag, gives] of [...byTag].toSorted(([one], [other]) => Order.String(one, other))) {
    const found = [...tagged].flatMap(([region, tags]) =>
      (tags.get(tag) ?? []).map((entity) => ({ region, entity })),
    );
    const [only] = found;
    const miss: TagMiss | undefined =
      only === undefined
        ? "no-entity"
        : found.length > 1
          ? "several-entities"
          : !isContainer(only.entity)
            ? "not-a-container"
            : only.entity.placement === undefined
              ? "no-template"
              : undefined;
    if (miss !== undefined || only?.entity.placement === undefined) {
      missed.set(tag, miss ?? "no-entity");
      continue;
    }
    const { placement } = only.entity;
    for (const { table, quest } of tablesOf(tag, gives, fileOf)) {
      tables.push(table);
      givers.set(table.name, {
        _tag: "Quest",
        ...(quest === undefined ? {} : { quest: decodeQuestId(quest) }),
      });
      placed.set(placement, [...(placed.get(placement) ?? []), table.name]);
    }
    joined.set(only.region, [...(joined.get(only.region) ?? []), tag]);
  }
  return { tables, files, givers, placed, joined, missed };
}

// `loot` with the quest-placed tables and the quest files they name.
export function withPlacedTables(loot: LootIndex, placements: QuestPlacements): LootIndex {
  const tables = new Map(loot.tables);
  for (const table of placements.tables) tables.set(table.name, table);
  return {
    ...loot,
    files: [...loot.files, ...placements.files],
    tables,
    tablesRead: loot.tablesRead + placements.tables.length,
  };
}

// A region's containers with the placed tables on the joined ones; a joined entity without loot
// of its own becomes a container, listed in `added` too.
export function withPlacedContainers(
  containers: ReadonlyArray<LootPlacement>,
  tagged: ReadonlyMap<string, ReadonlyArray<TaggedEntity>>,
  placements: QuestPlacements,
): {
  readonly containers: ReadonlyArray<LootPlacement>;
  readonly added: ReadonlyArray<LootPlacement>;
} {
  const listed = new Set(containers);
  const extra = [
    ...new Set(
      [...tagged.values()].flatMap((entities) =>
        entities.flatMap(({ placement }) =>
          placement !== undefined && !listed.has(placement) && placements.placed.has(placement)
            ? [placement]
            : [],
        ),
      ),
    ),
  ];
  const withTables = (placement: LootPlacement): LootPlacement => {
    const tables = placements.placed.get(placement);
    return tables === undefined ? placement : { ...placement, placed: tables };
  };
  return { containers: [...containers, ...extra].map(withTables), added: extra };
}
