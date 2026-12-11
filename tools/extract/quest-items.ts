// The quest of a quest item (docs/data-sources.md, Quest items): the one quest whose graphs check,
// count, take or hand out the item, else the one quest whose code the item's name or tags start with.
import { posix } from "node:path";
import { parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { stringsIn } from "./gwent.ts";
import type { ItemDraft } from "./loot.ts";
import { ownQuestAttribution, questCode } from "./quest-starts.ts";
import { chunkFields } from "./stored-fields.ts";

/** The condition classes that test an item the player carries, reads or wears. */
const ITEM_CONDITIONS: ReadonlySet<string> = new Set([
  "CQCHasItem",
  "CQCHasItemGE",
  "CQCItemQuantity",
  "W3QuestCond_IsItemQuantityMet",
  "W3QuestCond_BookHasBeenRead",
  "W3QuestCond_BookHasBeenReadExt",
  "W3QuestCond_IsItemEquipped",
  "W3QuestCond_ItemSelected",
]);
const SCRIPT_BLOCK = "CQuestScriptBlock";
// The block that gives a reward of gameplay/rewards by its `rewardName` (docs/data-sources.md, Item catalogue).
const REWARD_BLOCK = "CQuestRewardBlock";
// A script block's function that gives, takes or tests an item: AddItemQuest, RemoveItemQuest, …
const ITEM_FUNCTION = /item/i;

export interface QuestJournal {
  readonly guid: string;
  readonly baseName: string;
  readonly depotPath: string;
}

export interface QuestItems {
  /** Item name to quest GUID. */
  readonly quests: ReadonlyMap<string, string>;
  /** How each item found its quest, for the coverage report. */
  readonly byGraph: number;
  readonly byCode: number;
  /** Item name to the quest GUIDs whose rewards give it. */
  readonly rewards: ReadonlyMap<string, ReadonlySet<string>>;
}

/** The quest GUIDs of `journals` by each quest code their base name or file name starts with. */
export function journalsByCode(
  journals: ReadonlyArray<QuestJournal>,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const byCode = new Map<string, Array<string>>();
  for (const journal of journals) {
    const codes = new Set(
      [journal.baseName, posix.basename(journal.depotPath)].flatMap(
        (name) => questCode(name) ?? [],
      ),
    );
    for (const code of codes) byCode.set(code, [...(byCode.get(code) ?? []), journal.guid]);
  }
  return byCode;
}

/**
 * Whether an item may belong to a quest: it carries the `Quest` tag, or its name or a tag starts
 * with a quest code, as `th1010_pants_note`, an Ofieri letter the game does not tag, does.
 */
export const mayBelongToQuest = (item: ItemDraft): boolean =>
  item.quest ||
  [item.name, ...(item.definition?.tags ?? [])].some((name) => questCode(name) !== undefined);

/**
 * The quest of each item of `items`: the one quest of `journals` that the graphs holding an
 * item condition or an item script block naming the item belong to (`ownQuestAttribution`);
 * failing that, the one quest whose code the item's name or one of its tags starts with. And
 * the quests whose rewards give an item: each `CQuestRewardBlock` of a reward of `rewardItems`
 * counts for the quests its graph belongs to, or else for the one quest whose code the reward's
 * name starts with, or else for the one quest whose code a folder or file name of the blocks'
 * files starts with.
 */
export function readQuestItems(
  game: Game,
  items: ReadonlyArray<ItemDraft>,
  journals: ReadonlyArray<QuestJournal>,
  rewardItems: ReadonlyMap<string, ReadonlyArray<string>> = new Map(),
): QuestItems {
  const wanted = new Set(items.map((item) => item.name));
  const guids = new Set(journals.map((journal) => journal.guid));
  const seen = new Map<string, Set<string>>();
  const rewardQuests = new Map<string, Set<string>>();
  const rewardFiles = new Map<string, Set<string>>();
  for (const { entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    const resource = parseResource(game.read(entry.path), entry.path);
    let questOf: ReturnType<typeof ownQuestAttribution> | undefined;
    for (const chunk of resource.chunks) {
      if (chunk.className === REWARD_BLOCK) {
        const reward = chunkFields(resource, chunk).string("rewardName") ?? "";
        if (!rewardItems.has(reward)) continue;
        questOf ??= ownQuestAttribution(resource, guids);
        const list = rewardQuests.get(reward) ?? new Set<string>();
        rewardQuests.set(reward, list);
        rewardFiles.set(reward, (rewardFiles.get(reward) ?? new Set<string>()).add(entry.path));
        for (const quest of questOf(chunk) ?? []) list.add(quest);
        continue;
      }
      const isScript = chunk.className === SCRIPT_BLOCK;
      if (!isScript && !ITEM_CONDITIONS.has(chunk.className)) continue;
      if (
        isScript &&
        !ITEM_FUNCTION.test(chunkFields(resource, chunk).string("functionName") ?? "")
      ) {
        continue;
      }
      const named = stringsIn(chunk.properties, []).filter((value) => wanted.has(value));
      if (named.length === 0) continue;
      questOf ??= ownQuestAttribution(resource, guids);
      const quests = questOf(chunk) ?? new Set<string>();
      for (const item of named) {
        const list = seen.get(item) ?? new Set<string>();
        seen.set(item, list);
        for (const quest of quests) list.add(quest);
      }
    }
  }
  const byCodeOf = journalsByCode(journals);
  const quests = new Map<string, string>();
  let byGraph = 0;
  let byCode = 0;
  for (const item of items) {
    const found = [...(seen.get(item.name) ?? [])];
    if (found.length === 1 && found[0] !== undefined) {
      quests.set(item.name, found[0]);
      byGraph++;
      continue;
    }
    const codes = new Set(
      [item.name, ...(item.definition?.tags ?? [])].flatMap((name) => questCode(name) ?? []),
    );
    const candidates = new Set([...codes].flatMap((code) => byCodeOf.get(code) ?? []));
    const narrowed =
      found.length > 1 ? [...candidates].filter((quest) => found.includes(quest)) : [...candidates];
    if (narrowed.length === 1 && narrowed[0] !== undefined) {
      quests.set(item.name, narrowed[0]);
      byCode++;
    }
  }
  const rewards = new Map<string, Set<string>>();
  for (const [reward, found] of rewardQuests) {
    const candidates = byCodeOf.get(questCode(reward) ?? "") ?? [];
    // A block outside every journal quest's graph still sits in its quest's folder or file.
    const byPath = [
      ...new Set(
        [...(rewardFiles.get(reward) ?? [])].flatMap((path) =>
          path.split("/").flatMap((part) => byCodeOf.get(questCode(part) ?? "") ?? []),
        ),
      ),
    ];
    const given =
      found.size > 0
        ? [...found]
        : candidates.length === 1
          ? candidates
          : byPath.length === 1
            ? byPath
            : [];
    for (const item of rewardItems.get(reward) ?? []) {
      if (given.length === 0) continue;
      const list = rewards.get(item) ?? new Set<string>();
      rewards.set(item, list);
      for (const quest of given) list.add(quest);
    }
  }
  return { quests, byGraph, byCode, rewards };
}
