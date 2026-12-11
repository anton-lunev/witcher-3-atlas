// The quests whose files hand an item to Geralt or put it in the world (docs/data-sources.md,
// Quest givers): add-item blocks of the quest graphs, notice board errands, and the reward events
// and item scripts of dialogue scenes.
import { ByteReader } from "./bytes.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { Values } from "./cr2w-values.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { stringsIn } from "./gwent.ts";
import { type QuestJournal, journalsByCode } from "./quest-items.ts";
import { ownQuestAttribution, questCode } from "./quest-starts.ts";
import { chunkFields, isRecord } from "./stored-fields.ts";

/** Geralt's tag in a quest function's or scene function's target. */
export const PLAYER_TAG = "PLAYER";

/** Given to Geralt, or put on another entity: a container, a person or a notice board. */
export type Giving = "given" | "placed";

// The quest functions that add an item (`quest_function.ws`), with the parameter naming whom to.
// The Gwent merchants' card functions are left to Gwent's own card sources.
const ADD_FUNCTIONS: ReadonlyMap<string, string | undefined> = new Map([
  ["AddItemQuest", "targetTag"],
  ["AddItemQuestExt", "targetTag"],
  ["TransferItemQuest", "targetTag"],
  // Reads a book it first adds to Geralt's inventory.
  ["AddAndReadBook", undefined],
]);
// Parameters that name an entity or a category, not an item.
const NOT_ITEMS: ReadonlySet<string> = new Set([
  "targetTag",
  "sourceTag",
  "itemCategory",
  "itemTag",
  "boardTag",
]);
const ERRANDS = "AddErrandsToTheNoticeBoard";
const SCENE_BLOCK = "CQuestSceneBlock";
const SCENE_REWARD_EVENT = "CStorySceneEventReward";
const SCENE_SCRIPT = "CStorySceneScript";
// The scene section classes whose tail holds the section's events.
const SCENE_SECTION = /^CStoryScene(?:Cutscene|Video)?Section$/;
const SCENE_FUNCTIONS = ["AddItemOnNPC_S", "GiveRewardToPlayer"];
// Only a file that names one of these is parsed.
const GRAPH_NEEDLES = [...ADD_FUNCTIONS.keys(), ERRANDS, SCENE_BLOCK].map((name) =>
  Buffer.from(name),
);
const SCENE_NEEDLES = [SCENE_REWARD_EVENT, ...SCENE_FUNCTIONS].map((name) => Buffer.from(name));
// Debug, test, QA and demo files, and the engine's reference level: their gives are no player's.
const DEBUG_FILE =
  /^engine\/|(?:^|[/_])(?:debug|test(?:ing|s)?|qa|demo|review|reference_level)(?:[/_.]|$)/;
// A quest folder at any depth (`quests/`, `dlc/bob/data/quests/`, `dlc/bob/data/living_world/quests/`),
// and an add-on's quest file at its data root.
const QUEST_FILE = /(?:^|\/)quests?\/|^dlc\/[^/]+\/data\/[^/]+\.w2(?:quest|phase)$/;

/** The folder a give's file is counted under: two folders deep, or an add-on's data folder and one more. */
export const giverFolder = (file: string): string => {
  const parts = file.split("/").slice(0, -1);
  return (parts[0] === "dlc" ? parts.slice(0, 4) : parts.slice(0, 2)).join("/") || ".";
};

const mentions = (bytes: Uint8Array, needles: ReadonlyArray<Buffer>): boolean => {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return needles.some((needle) => buffer.includes(needle));
};

/** One item a quest or scene file gives, before its quest is known. */
interface GiveDraft {
  readonly item: string;
  readonly giving: Giving | "reward";
  /** The quests of the block's own graph; empty for a scene's event or a block outside them. */
  readonly quests: ReadonlySet<string>;
  readonly file: string;
  readonly target?: GiveTarget;
}

// The tag an add block puts an item on, and how many it puts there.
export interface GiveTarget {
  readonly tag: string;
  readonly quantity: number;
}

// One give with its quests resolved; `quests` is empty for an unnamed give.
export interface ResolvedGive {
  readonly item: string;
  readonly giving: Giving | "reward";
  readonly quests: ReadonlyArray<string>;
  readonly file: string;
  readonly debug: boolean;
  // An unnamed give counts only from a quest folder.
  readonly questFolder: boolean;
  readonly target?: GiveTarget;
}

export interface QuestGiveScan {
  readonly gives: ReadonlyArray<ResolvedGive>;
  readonly scenes: number;
  readonly unreadScenes: ReadonlyArray<string>;
}

export interface QuestGivers {
  /** Item name to the quest GUIDs that hand it to Geralt. */
  readonly given: ReadonlyMap<string, ReadonlySet<string>>;
  /** Item name to the quest GUIDs that put it on another entity. */
  readonly placed: ReadonlyMap<string, ReadonlySet<string>>;
  /** Item name to the quest GUIDs whose scenes give a reward that holds it. */
  readonly rewards: ReadonlyMap<string, ReadonlySet<string>>;
  /** Items a file under the quest folders that no quest the atlas knows plays hands over, or places. */
  readonly unnamedGiven: ReadonlySet<string>;
  readonly unnamedPlaced: ReadonlySet<string>;
  /** Gives read, those resolved to a quest, and those of debug, test, QA and demo files. */
  readonly found: number;
  readonly named: number;
  readonly debug: number;
  /** The unnamed gives by `giverFolder`. */
  readonly unnamedByFolder: ReadonlyMap<string, number>;
  /** Scenes read, and those skipped for a layout the reader does not know. */
  readonly scenes: number;
  readonly unreadScenes: ReadonlyArray<string>;
}

/** A script block's `parameters`: each name with its variant's value. */
function parameters(chunk: Cr2wChunk): ReadonlyArray<{ name: string; value: unknown }> {
  const list = chunk.properties["parameters"];
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry["name"] !== "string") return [];
    const variant = entry["value"];
    return [{ name: entry["name"], value: isRecord(variant) ? variant["value"] : undefined }];
  });
}

const named = (value: unknown, wanted: ReadonlySet<string>): ReadonlyArray<string> => [
  ...new Set(stringsIn(value, []).filter((name) => wanted.has(name))),
];

/** The gives of one quest graph block, and the scene a scene block plays. */
function readGraph(
  resource: Resource,
  wanted: ReadonlySet<string>,
  questGuids: ReadonlySet<string>,
  gives: Array<GiveDraft>,
  plays: Map<string, Array<{ readonly quests: ReadonlySet<string>; readonly file: string }>>,
): void {
  let questOf: ReturnType<typeof ownQuestAttribution> | undefined;
  const quests = (chunk: Cr2wChunk) => {
    questOf ??= ownQuestAttribution(resource, questGuids);
    return questOf(chunk) ?? new Set<string>();
  };
  const file = resource.file;
  for (const chunk of resource.chunks) {
    if (chunk.className === SCENE_BLOCK) {
      const scene = chunk.properties["scene"];
      const path = isRecord(scene) && typeof scene["import"] === "string" ? scene["import"] : "";
      if (path === "") continue;
      plays.set(path, [...(plays.get(path) ?? []), { quests: quests(chunk), file }]);
      continue;
    }
    if (chunk.className !== "CQuestScriptBlock") continue;
    const functionName = chunkFields(resource, chunk).string("functionName") ?? "";
    const params = parameters(chunk);
    if (functionName === ERRANDS) {
      // Taking the notice adds its `addedItemName` (`W3NoticeBoard.AcceptNewQuest`, board.ws).
      const errands = params.find((param) => param.name === "errandDetails")?.value;
      const items = (Array.isArray(errands) ? errands : []).flatMap((errand: unknown) =>
        isRecord(errand) ? named(errand["addedItemName"], wanted) : [],
      );
      for (const item of items) gives.push({ item, giving: "placed", quests: quests(chunk), file });
      continue;
    }
    if (!ADD_FUNCTIONS.has(functionName)) continue;
    const targetParam = ADD_FUNCTIONS.get(functionName);
    const target =
      targetParam === undefined
        ? PLAYER_TAG
        : params.find((param) => param.name === targetParam)?.value;
    const source = params.find((param) => param.name === "sourceTag")?.value;
    // Moving Geralt's own item away gives him nothing.
    if (source === PLAYER_TAG) continue;
    const giving: Giving = target === PLAYER_TAG ? "given" : "placed";
    const items = named(
      params.filter((param) => !NOT_ITEMS.has(param.name)).map((param) => param.value),
      wanted,
    );
    const counts = giving === "placed" ? quantities(params) : undefined;
    for (const item of items) {
      gives.push({
        item,
        giving,
        quests: quests(chunk),
        file,
        ...(counts === undefined || typeof target !== "string"
          ? {}
          : { target: { tag: target, quantity: counts.get(item) ?? 1 } }),
      });
    }
  }
}

// A quantity of 0 or none stored adds one (`quest_function.ws`); TransferItemQuest's -1, "all", is
// read as one.
const quantityOf = (value: unknown): number =>
  typeof value === "number" && value > 1 ? Math.round(value) : 1;

// `itemName` with `quantity`, and each `items` entry: an `SItem`, or an `SItemExt` whose
// `itemName` is a struct.
function quantities(
  params: ReadonlyArray<{ readonly name: string; readonly value: unknown }>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const add = (item: unknown, quantity: unknown) => {
    const name = isRecord(item) ? item["itemName"] : item;
    if (typeof name === "string" && name !== "") {
      counts.set(name, (counts.get(name) ?? 0) + quantityOf(quantity));
    }
  };
  const value = (name: string) => params.find((param) => param.name === name)?.value;
  add(value("itemName"), value("quantity"));
  const list = value("items");
  for (const entry of Array.isArray(list) ? list : []) {
    if (isRecord(entry)) add(entry["itemName"], entry["quantity"]);
  }
  return counts;
}

/**
 * The events of a scene section's tail: a u32 count, then each event as its size in bytes (the
 * size field included), its class name index and its property list (docs/data-sources.md, Quest
 * givers). A size that runs past the tail is corrupt input.
 */
export function sceneEvents(
  resource: Resource,
  values: Values,
  chunk: Cr2wChunk,
): ReadonlyArray<{ readonly className: string; readonly properties: Record<string, unknown> }> {
  if (chunk.tail.length === 0) return [];
  const reader = new ByteReader(chunk.tail, resource.file);
  const count = reader.u32();
  const events: Array<{ className: string; properties: Record<string, unknown> }> = [];
  for (let index = 0; index < count; index++) {
    const start = reader.offset;
    const size = reader.u32();
    const className = resource.names[reader.u16()];
    if (size < 6 || className === undefined) {
      return reader.fail(`scene event ${index} has size ${size} or no class name`, start);
    }
    const { properties } = values.chunk(reader.part(start + 6, size - 6));
    events.push({ className, properties: { ...properties } });
    reader.seek(start + size);
  }
  return events;
}

/** The gives of one dialogue scene: its reward events and its item scripts. */
function readScene(
  resource: Resource,
  wanted: ReadonlySet<string>,
  rewardItems: ReadonlyMap<string, ReadonlyArray<string>>,
  gives: Array<GiveDraft>,
): void {
  const values = new Values({
    names: resource.names,
    imports: resource.imports,
    chunkCount: resource.chunks.length,
  });
  const file = resource.file;
  const none = new Set<string>();
  const rewards = (reward: unknown) =>
    (typeof reward === "string" ? (rewardItems.get(reward) ?? []) : []).filter((item) =>
      wanted.has(item),
    );
  for (const chunk of resource.chunks) {
    if (chunk.className === SCENE_SCRIPT) {
      const functionName = chunkFields(resource, chunk).string("functionName") ?? "";
      if (!SCENE_FUNCTIONS.includes(functionName)) continue;
      // A scene script's parameters are its tail: a property list without the leading zero.
      const bytes = new Uint8Array(chunk.tail.length + 1);
      bytes.set(chunk.tail, 1);
      const { properties } = values.chunk(new ByteReader(bytes, file));
      if (functionName === "GiveRewardToPlayer") {
        for (const item of rewards(properties["rewardName"]))
          gives.push({ item, giving: "reward", quests: none, file });
        continue;
      }
      const giving: Giving = properties["npc"] === PLAYER_TAG ? "given" : "placed";
      for (const item of named(properties["item_name"], wanted))
        gives.push({ item, giving, quests: none, file });
      continue;
    }
    if (!SCENE_SECTION.test(chunk.className)) continue;
    for (const event of sceneEvents(resource, values, chunk)) {
      if (event.className !== SCENE_REWARD_EVENT) continue;
      for (const item of named(event.properties["itemName"], wanted))
        gives.push({ item, giving: "given", quests: none, file });
      for (const item of rewards(event.properties["rewardName"]))
        gives.push({ item, giving: "reward", quests: none, file });
    }
  }
}

/**
 * The quests of `journals` that give each item of `wanted`, by docs/data-sources.md, Quest givers:
 * a graph block counts for the quests of the innermost graph around it that names one, else for
 * those of the phase blocks that play its file (`playing`, from `playingQuests`); a scene for those
 * of every scene block that plays it; failing that, the one quest whose code a folder or file name
 * of the block's file, or of a file that plays the scene, starts with. A give no quest takes is
 * unnamed, and counts only from a file under the quest folders. Debug, test, QA and demo files are
 * left out.
 */
export function readQuestGivers(
  game: Game,
  wanted: ReadonlySet<string>,
  journals: ReadonlyArray<QuestJournal>,
  rewardItems: ReadonlyMap<string, ReadonlyArray<string>>,
  playing: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): QuestGivers {
  return questGiversOf(readQuestGives(game, wanted, journals, rewardItems, playing), wanted);
}

// Every give of the items of `items`, each with its quests by the rule of `readQuestGivers`.
export function readQuestGives(
  game: Game,
  items: ReadonlySet<string>,
  journals: ReadonlyArray<QuestJournal>,
  rewardItems: ReadonlyMap<string, ReadonlyArray<string>>,
  playing: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): QuestGiveScan {
  const questGuids = new Set(journals.map((journal) => journal.guid));
  const gives: Array<GiveDraft> = [];
  const plays = new Map<
    string,
    Array<{ readonly quests: ReadonlySet<string>; readonly file: string }>
  >();
  for (const { entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    const bytes = game.read(entry.path);
    if (!mentions(bytes, GRAPH_NEEDLES)) continue;
    readGraph(parseResource(bytes, entry.path), items, questGuids, gives, plays);
  }
  let scenes = 0;
  const unreadScenes: Array<string> = [];
  for (const { entry } of game.list(".w2scene")) {
    const bytes = game.read(entry.path);
    if (!mentions(bytes, SCENE_NEEDLES)) continue;
    scenes++;
    // A scene's events are read from undecoded bytes; one laid out otherwise is skipped and counted.
    const found: Array<GiveDraft> = [];
    try {
      readScene(parseResource(bytes, entry.path), items, rewardItems, found);
    } catch (error) {
      if (!(error instanceof CorruptInput)) throw error;
      unreadScenes.push(entry.path);
      continue;
    }
    gives.push(...found);
  }
  const byCode = journalsByCode(journals);
  const byPath = (paths: Iterable<string>): ReadonlyArray<string> => {
    const found = new Set(
      [...paths].flatMap((path) =>
        path.split("/").flatMap((part) => byCode.get(questCode(part) ?? "") ?? []),
      ),
    );
    return found.size === 1 ? [...found] : [];
  };
  // A graph block outside any named graph takes the quests that play its file.
  const own = (quests: ReadonlySet<string>, file: string): ReadonlySet<string> =>
    quests.size > 0 ? quests : (playing.get(file) ?? quests);
  const resolved = gives.map((give): ResolvedGive => {
    const debug = DEBUG_FILE.test(give.file);
    const played = (plays.get(give.file) ?? []).filter(({ file }) => !DEBUG_FILE.test(file));
    const fromGraph = new Set([
      ...own(give.quests, give.file),
      ...played.flatMap(({ quests, file }) => [...own(quests, file)]),
    ]);
    const quests = debug
      ? []
      : fromGraph.size > 0
        ? [...fromGraph]
        : byPath([give.file, ...played.map(({ file }) => file)]);
    return {
      item: give.item,
      giving: give.giving,
      quests,
      file: give.file,
      debug,
      questFolder: QUEST_FILE.test(give.file),
      ...(give.target === undefined ? {} : { target: give.target }),
    };
  });
  return { gives: resolved, scenes, unreadScenes };
}

// The givers of the items of `wanted` among the gives of `scan`.
export function questGiversOf(scan: QuestGiveScan, wanted: ReadonlySet<string>): QuestGivers {
  const gives = scan.gives.filter((give) => wanted.has(give.item));
  const given = new Map<string, Set<string>>();
  const placed = new Map<string, Set<string>>();
  const rewards = new Map<string, Set<string>>();
  const unnamedGiven = new Set<string>();
  const unnamedPlaced = new Set<string>();
  const unnamedByFolder = new Map<string, number>();
  let namedCount = 0;
  let debug = 0;
  for (const give of gives) {
    if (give.debug) {
      debug++;
      continue;
    }
    if (give.quests.length === 0) {
      const folder = giverFolder(give.file);
      unnamedByFolder.set(folder, (unnamedByFolder.get(folder) ?? 0) + 1);
      if (give.questFolder) {
        (give.giving === "placed" ? unnamedPlaced : unnamedGiven).add(give.item);
      }
      continue;
    }
    namedCount++;
    const into = give.giving === "given" ? given : give.giving === "placed" ? placed : rewards;
    const list = into.get(give.item) ?? new Set<string>();
    into.set(give.item, list);
    for (const quest of give.quests) list.add(quest);
  }
  return {
    given,
    placed,
    rewards,
    unnamedGiven,
    unnamedPlaced,
    found: gives.length,
    named: namedCount,
    debug,
    unnamedByFolder,
    scenes: scan.scenes,
    unreadScenes: scan.unreadScenes,
  };
}

// One item an add block puts on a tag; `quests` is empty when the give is unnamed.
export interface TagGive {
  readonly item: string;
  readonly quantity: number;
  readonly quests: ReadonlyArray<string>;
  readonly file: string;
}

// The gives an add block puts on a tag other than `PLAYER`, by tag: those that count, named or
// unnamed in a quest folder.
export function givesByTag(scan: QuestGiveScan): ReadonlyMap<string, ReadonlyArray<TagGive>> {
  const byTag = new Map<string, Array<TagGive>>();
  for (const give of scan.gives) {
    const { target } = give;
    if (target === undefined || give.debug) continue;
    if (give.quests.length === 0 && !give.questFolder) continue;
    const list = byTag.get(target.tag) ?? [];
    list.push({ item: give.item, quantity: target.quantity, quests: give.quests, file: give.file });
    byTag.set(target.tag, list);
  }
  return byTag;
}
