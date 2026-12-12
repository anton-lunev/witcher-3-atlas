import { posix } from "node:path";
import { Order } from "effect";
import type { Cr2wChunk, Resource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { QuestStartPin } from "../../src/data/schema.ts";
import type { Game } from "./game.ts";
import {
  type GraphPlace,
  type QuestGraphs,
  QUEST_GRAPH,
  SCRIPT_BLOCK,
  blockKey,
  graphOf,
  nextPlaces,
  placeId,
  previousPlaces,
  readQuestGraphs,
  topGraph,
} from "./quest-graph.ts";
import { type StoredFields, chunkFields, chunkOf } from "./stored-fields.ts";

/** A script block that marks where a quest starts, and the quest it belongs to. */
export interface StartMarker {
  /** The quest's GUID. */
  readonly quest: string;
  readonly marker: "notice-board" | "quest-available";
  readonly tag: string;
  readonly bundle: string;
  readonly depotPath: string;
  /** The script block. */
  readonly chunk: number;
  /** The map pin a quest-available marker's type names; absent for one the atlas has no pin for. */
  readonly pin?: QuestStartPin;
  /** How a marker its own graph gives no single quest was attributed; absent when its graph does. */
  readonly attribution?: "playing-graph" | "quest-code";
}

/** A marker the attribution rule gives no quest. */
interface UnattributedMarker {
  readonly depotPath: string;
  readonly chunk: number;
  readonly tag: string;
  readonly reason: "ambiguous" | "no-journal-reference";
}

export interface StartScan {
  /** Sorted by depotPath, then chunk. */
  readonly markers: ReadonlyArray<StartMarker>;
  /** Sorted by depotPath, then chunk. */
  readonly unattributed: ReadonlyArray<UnattributedMarker>;
}

const JOURNAL_PATH = "CJournalPath";

/** The properties through which a graph block or condition names a journal entry. */
const REFERENCE_FIELDS = [
  "questEntry",
  "mappinEntry",
  "manualObjective",
  "objectiveEntry",
  "entry",
  "manualQuest",
  "questHuntingTag",
  "creatureHuntingClue",
  "journalEntryToBeOpened",
];

/** How many `CJournalPath` links of a chain are read. */
const MAX_PATH_LINKS = 16;

/** Orders records by their depot path, then their chunk. */
export const byFileChunk = Order.Struct({ depotPath: Order.String, chunk: Order.Number });

/**
 * The stored parameters of a script block, by `name`, each its variant's
 * fields; the first of two with one name wins. A parameter whose value is an
 * empty variant (`null`) counts as not stored.
 */
function parametersOf(block: StoredFields): ReadonlyMap<string, StoredFields> {
  const parameters = new Map<string, StoredFields>();
  for (const record of block.records("parameters")) {
    const name = record.string("name");
    if (name === undefined || parameters.has(name)) {
      continue;
    }
    const variant = record.variant("value");
    if (variant !== undefined) {
      parameters.set(name, variant);
    }
  }
  return parameters;
}

// The pin `EnableDynamicMappin` shows for each type (`quest_function.ws` lines 6129–6189); a type
// not stored is the enum's first, `EDM_QuestAvailable`. The `EP3` types name `QuestAvailableLy`, which has no symbol.
const PIN_OF_TYPE: ReadonlyMap<string | undefined, QuestStartPin> = new Map([
  [undefined, "QuestAvailable"],
  ["EDM_QuestAvailable", "QuestAvailable"],
  ["EDM_QuestAvailableFromNonActor", "QuestAvailable"],
  ["EDM_EP1QuestAvailable", "QuestAvailableHoS"],
  ["EDM_EP1QuestAvailableFromNonActor", "QuestAvailableHoS"],
  ["EDM_EP2QuestAvailable", "QuestAvailableBaW"],
  ["EDM_EP2QuestAvailableFromNonActor", "QuestAvailableBaW"],
]);

const pinOf = (type: string | undefined): { readonly pin?: QuestStartPin } => {
  const pin = PIN_OF_TYPE.get(type);
  return pin === undefined ? {} : { pin };
};

/** The marker kind, tag and pin of a script block, or `undefined` when it is no marker. */
function markerOf(
  resource: Resource,
  block: Cr2wChunk,
):
  | {
      readonly marker: StartMarker["marker"];
      readonly tag: string;
      readonly pin?: QuestStartPin;
    }
  | undefined {
  const fields = chunkFields(resource, block);
  const functionName = fields.string("functionName");
  if (functionName === "EnableDynamicMappin") {
    const parameters = parametersOf(fields);
    const type = parameters.get("type")?.string("value");
    const tag = parameters.get("tag")?.string("value");
    return parameters.get("enable")?.boolean("value") === true &&
      (type === undefined || type.includes("QuestAvailable")) &&
      tag !== undefined
      ? { marker: "quest-available", tag, ...pinOf(type) }
      : undefined;
  }
  if (functionName === "AddErrandsToTheNoticeBoard") {
    const parameters = parametersOf(fields);
    const tag = parameters.get("boardTag")?.string("value");
    const startsQuest = (parameters.get("errandDetails")?.records("value") ?? []).some(
      (errand) =>
        (errand.string("newQuestFact") ?? "") !== "" && errand.boolean("displayAsFluff") !== true,
    );
    return startsQuest && tag !== undefined ? { marker: "notice-board", tag } : undefined;
  }
  return undefined;
}

/** The `CJournalPath` chunk a stored value points at; any other value is no reference. */
function journalPathAt(resource: Resource, value: unknown): Cr2wChunk | undefined {
  const index = chunkOf(value);
  const target = index === undefined ? undefined : resource.chunks[index];
  return target?.className === JOURNAL_PATH ? target : undefined;
}

/** Adds to `quests` the GUIDs of `questGuids` that the chain starting at `path` contains, `guid` then `child`, up to 16 links. */
function addQuestsOfPath(
  resource: Resource,
  path: Cr2wChunk,
  questGuids: ReadonlySet<string>,
  quests: Set<string>,
): void {
  let link: Cr2wChunk | undefined = path;
  for (let count = 0; link !== undefined && count < MAX_PATH_LINKS; count++) {
    const fields = chunkFields(resource, link);
    const guid = fields.string("guid");
    if (guid !== undefined && questGuids.has(guid)) {
      quests.add(guid);
    }
    const child = fields.chunk("child");
    const next = child === undefined ? undefined : resource.chunks[child];
    link = next?.className === JOURNAL_PATH ? next : undefined;
  }
}

/** The quests of `questGuids` that `chunk` refers to through one of the reference properties; `undefined` for none. */
function questsOf(
  resource: Resource,
  chunk: Cr2wChunk,
  questGuids: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
  let quests: Set<string> | undefined;
  for (const field of REFERENCE_FIELDS) {
    const path = journalPathAt(resource, chunk.properties[field]);
    if (path !== undefined) {
      quests ??= new Set();
      addQuestsOfPath(resource, path, questGuids, quests);
    }
  }
  return quests !== undefined && quests.size > 0 ? quests : undefined;
}

/** The `CQuestGraph` ancestors of `chunk`, innermost first, by `parent`; a loop of parents is corrupt input. */
function scopeOf(resource: Resource, chunk: Cr2wChunk): ReadonlyArray<number> {
  const graphs: Array<number> = [];
  const seen = new Set<number>([chunk.index]);
  for (let parent = resource.chunks[chunk.parent]; parent !== undefined;) {
    if (seen.has(parent.index)) {
      throw new CorruptInput({
        file: resource.file,
        offset: 0,
        reason: `chunk ${chunk.index}: the parents of the chunk loop at chunk ${parent.index}`,
      });
    }
    seen.add(parent.index);
    if (parent.className === QUEST_GRAPH) {
      graphs.push(parent.index);
    }
    parent = resource.chunks[parent.parent];
  }
  return graphs;
}

/** The quests the innermost referring graph around `chunk` names; `undefined` when no graph around it names one. */
function scopeQuests(
  resource: Resource,
  chunk: Cr2wChunk,
  questsByGraph: ReadonlyMap<number, ReadonlySet<string>>,
): ReadonlySet<string> | undefined {
  const graph = scopeOf(resource, chunk).find((index) => questsByGraph.has(index));
  return graph === undefined ? undefined : questsByGraph.get(graph);
}

/** Each graph of `resource` to the quests of `questGuids` its referring chunks name. */
function questsByGraphOf(
  resource: Resource,
  questGuids: ReadonlySet<string>,
): ReadonlyMap<number, ReadonlySet<string>> {
  const questsByGraph = new Map<number, Set<string>>();
  for (const chunk of resource.chunks) {
    const quests =
      chunk.className === JOURNAL_PATH ? undefined : questsOf(resource, chunk, questGuids);
    if (quests === undefined) continue;
    for (const graph of scopeOf(resource, chunk)) {
      const named = questsByGraph.get(graph) ?? new Set<string>();
      questsByGraph.set(graph, named);
      for (const quest of quests) named.add(quest);
    }
  }
  return questsByGraph;
}

/**
 * The quests a chunk of `resource` belongs to when a reference counts only for the graph that
 * holds it: those of the innermost graph around `chunk` whose own chunks name a quest of
 * `questGuids`. A quest a sibling phase names does not reach the chunk, unlike `questsByGraphOf`.
 */
export function ownQuestAttribution(
  resource: Resource,
  questGuids: ReadonlySet<string>,
): (chunk: Cr2wChunk) => ReadonlySet<string> | undefined {
  const questsByGraph = new Map<number, Set<string>>();
  for (const chunk of resource.chunks) {
    const quests =
      chunk.className === JOURNAL_PATH ? undefined : questsOf(resource, chunk, questGuids);
    const [graph] = quests === undefined ? [] : scopeOf(resource, chunk);
    if (quests === undefined || graph === undefined) continue;
    const named = questsByGraph.get(graph) ?? new Set<string>();
    questsByGraph.set(graph, named);
    for (const quest of quests) named.add(quest);
  }
  return (chunk) => scopeQuests(resource, chunk, questsByGraph);
}

/** How many phase blocks up the playing-graph rule looks. */
const MAX_PLAYING_LEVELS = 4;

/**
 * The quests of the phase blocks that play a graph file, by the playing-graph rule: a block's own
 * graph's quests, else those of the blocks that play its file, up to `MAX_PLAYING_LEVELS` up.
 */
function playingRule(graphs: QuestGraphs, questGuids: ReadonlySet<string>) {
  const scopes = new Map<string, ReadonlyMap<number, ReadonlySet<string>>>();
  const scopeOfFile = (path: string): ReadonlyMap<number, ReadonlySet<string>> => {
    let scope = scopes.get(path);
    const file = graphs.files.get(path);
    if (scope === undefined && file !== undefined) {
      scope = questsByGraphOf(file.resource, questGuids);
      scopes.set(path, scope);
    }
    return scope ?? new Map();
  };
  const playing = (path: string, level: number, seen: Set<string>): ReadonlySet<string> => {
    const quests = new Set<string>();
    if (level > MAX_PLAYING_LEVELS || seen.has(path)) return quests;
    seen.add(path);
    for (const key of graphs.playedBy(path)) {
      const block = graphs.block(key);
      if (block === undefined) continue;
      const parent = block.file.resource;
      const named = scopeQuests(parent, block.chunk, scopeOfFile(parent.file));
      for (const quest of named ?? playing(parent.file, level + 1, seen)) quests.add(quest);
    }
    return quests;
  };
  return { scopeOfFile, playing };
}

/** Each graph file another file plays, to the quests of its players (`playingRule`), where any. */
export function playingQuests(
  graphs: QuestGraphs,
  questGuids: ReadonlySet<string>,
): ReadonlyMap<string, ReadonlySet<string>> {
  const { playing } = playingRule(graphs, questGuids);
  return new Map(
    [...graphs.files.keys()].flatMap((path) => {
      const quests = playing(path, 1, new Set());
      return quests.size === 0 ? [] : [[path, quests] as const];
    }),
  );
}

// A quest code at the start of a tag, file or journal name: q104, sq101, mq1033, mh105, cg700, th1009, hr201.
const QUEST_CODE = /^(?:q|sq|mq|mh|cg|th|hr|br|ff)\d{3,4}(?=[^0-9]|$)/i;

/** The quest code `name` starts with, lower case; `undefined` for none. */
export const questCode = (name: string): string | undefined =>
  QUEST_CODE.exec(name.trim())?.[0].toLowerCase();

export function journalCodes(journal: { readonly baseName: string; readonly depotPath: string }) {
  return [
    ...new Set(
      [journal.baseName, posix.basename(journal.depotPath)].flatMap(
        (name) => questCode(name) ?? [],
      ),
    ),
  ];
}

/**
 * The start markers of every `.w2quest` and `.w2phase` file of `game`, each
 * given to the quest of `questGuids` that its innermost referring graph names,
 * by the rule of `docs/data-sources.md`, section Quests, part Where a quest
 * starts. A marker that rule leaves out is given, in order, to the one quest
 * the graphs that play its file name (looking up to four phase blocks out),
 * then to the one quest of its candidates whose code its tag or file name
 * starts with (`codes`, each quest's codes). Only a quest of `located`, a
 * journal that stores its area, is a candidate of those two rules: a chapter's
 * umbrella journal names every phase it plays. A value stored with the wrong
 * type and a loop of parents are corrupt input for that file.
 */
export function readStartMarkers(
  game: Game,
  questGuids: ReadonlySet<string>,
  graphs: QuestGraphs = readQuestGraphs(game),
  codes: ReadonlyMap<string, ReadonlyArray<string>> = new Map(),
  located: ReadonlySet<string> = questGuids,
): StartScan {
  const { scopeOfFile, playing } = playingRule(graphs, questGuids);
  const byCode = (candidates: Iterable<string>, names: ReadonlyArray<string>) => {
    const wanted = new Set(names.flatMap((name) => questCode(name) ?? []));
    const matched = [...candidates].filter((quest) =>
      (codes.get(quest) ?? []).some((code) => wanted.has(code)),
    );
    return matched.length === 1 ? matched[0] : undefined;
  };
  const markers: Array<StartMarker> = [];
  const unattributed: Array<UnattributedMarker> = [];
  for (const [path, { bundle, resource }] of graphs.files) {
    const scope = scopeOfFile(path);
    for (const block of resource.chunks) {
      const found = block.className === SCRIPT_BLOCK ? markerOf(resource, block) : undefined;
      if (found === undefined) continue;
      const quests = scopeQuests(resource, block, scope);
      const [quest] = quests ?? [];
      const at = {
        depotPath: path,
        chunk: block.index,
        tag: found.tag,
        ...(found.pin === undefined ? {} : { pin: found.pin }),
      };
      if (quests?.size === 1 && quest !== undefined) {
        markers.push({ quest, marker: found.marker, bundle, ...at });
        continue;
      }
      const played = new Set(
        [...(quests === undefined ? playing(path, 1, new Set()) : [])].filter((each) =>
          located.has(each),
        ),
      );
      const [player] = played;
      const names = [found.tag, posix.basename(path)];
      const candidates = quests ?? (played.size > 1 ? played : questGuids);
      const coded = byCode(
        [...candidates].filter((each) => located.has(each)),
        names,
      );
      if (played.size === 1 && player !== undefined) {
        markers.push({
          quest: player,
          marker: found.marker,
          bundle,
          ...at,
          attribution: "playing-graph",
        });
      } else if (coded !== undefined) {
        markers.push({
          quest: coded,
          marker: found.marker,
          bundle,
          ...at,
          attribution: "quest-code",
        });
      } else {
        unattributed.push({
          depotPath: path,
          chunk: block.index,
          tag: found.tag,
          reason: quests === undefined ? "no-journal-reference" : "ambiguous",
        });
      }
    }
  }
  return {
    markers: markers.toSorted(byFileChunk),
    unattributed: unattributed.toSorted(byFileChunk),
  };
}

/** A graph block, as evidence. */
export interface GraphRef {
  readonly bundle: string;
  readonly depotPath: string;
  readonly chunk: number;
}

/** A block upstream of a quest's first activation that tells where the player starts it. */
type StartClue =
  | {
      readonly kind: "readable";
      readonly item: string;
      /** A book the player reads, or an item the player holds. */
      readonly from: "book" | "item";
      readonly block: GraphRef;
    }
  | { readonly kind: "trigger-area"; readonly tag: string; readonly block: GraphRef }
  | {
      readonly kind: "conversation";
      readonly tags: ReadonlyArray<string>;
      readonly block: GraphRef;
    };

export function clueNames(clue: StartClue): ReadonlyArray<string> {
  if (clue.kind === "readable") return [clue.item];
  if (clue.kind === "trigger-area") return [clue.tag];
  return clue.tags;
}

/** What the nearest blocks upstream of a quest's first activation say. */
export interface QuestWalk {
  readonly clues: ReadonlyArray<StartClue>;
  /** The quests whose success leads there, by GUID, sorted, each with the block that succeeds it. */
  readonly after: ReadonlyArray<{ readonly quest: string; readonly block: GraphRef }>;
}

/** The story phase a quest graph activates for a community before a block. */
export interface StoryPhaseRef {
  readonly community: string;
  readonly phase: string;
  readonly setter: GraphRef;
}

const JOURNAL_QUEST_BLOCK = "CJournalQuestBlock";
const DIALOG_BLOCK = "CQuestInteractionDialogBlock";
const PHASE_SETTER = "CQuestStoryPhaseSetterBlock";
const ACTIVATE_PHASE = "CActivateStoryPhase";
const TRIGGER_CONDITIONS = ["CQuestEnterTriggerCondition", "CQuestInsideTriggerCondition"];
const PLAYER = "PLAYER";

/** How many connections back a walk looks from a quest's activations or a marker. */
const MAX_WALK_DEPTH = 100;
/** How many blocks the check that a block is downstream of its own quest visits. */
const MAX_DOWNSTREAM_BLOCKS = 5000;

const refOf = (graphs: QuestGraphs, key: string): GraphRef | undefined => {
  const block = graphs.block(key);
  return block === undefined
    ? undefined
    : { bundle: block.file.bundle, depotPath: block.file.resource.file, chunk: block.chunk.index };
};

/** The last GUID of the `CJournalPath` chain at `path`. */
function lastGuidOf(resource: Resource, path: Cr2wChunk): string | undefined {
  let last: string | undefined;
  let link: Cr2wChunk | undefined = path;
  for (let count = 0; link !== undefined && count < MAX_PATH_LINKS; count++) {
    const fields = chunkFields(resource, link);
    last = fields.string("guid") ?? last;
    const child = fields.chunk("child");
    const next = child === undefined ? undefined : resource.chunks[child];
    link = next?.className === JOURNAL_PATH ? next : undefined;
  }
  return last;
}

/** The chunks a block's own properties point at, outside its connections, and those they point at in turn. */
function ownedChunks(resource: Resource, block: Cr2wChunk): ReadonlyArray<Cr2wChunk> {
  const found: Array<Cr2wChunk> = [];
  const seen = new Set<number>([block.index]);
  const visit = (value: unknown): void => {
    const index = chunkOf(value);
    if (index !== undefined) {
      const chunk = resource.chunks[index];
      // A phase block's embedded graph and the blocks it holds are blocks of their own.
      const owned =
        chunk !== undefined &&
        chunk.className !== JOURNAL_PATH &&
        chunk.className !== QUEST_GRAPH &&
        !("cachedConnections" in chunk.properties);
      if (chunk !== undefined && owned && !seen.has(index)) {
        seen.add(index);
        found.push(chunk);
        for (const property of Object.values(chunk.properties)) visit(property);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (typeof value === "object" && value !== null && !ArrayBuffer.isView(value)) {
      for (const item of Object.values(value)) visit(item);
    }
  };
  for (const [field, value] of Object.entries(block.properties)) {
    if (field !== "cachedConnections") visit(value);
  }
  return found;
}

/** The clues one block gives, without the success of another quest. */
function cluesOf(resource: Resource, block: Cr2wChunk, ref: GraphRef): ReadonlyArray<StartClue> {
  const clues: Array<StartClue> = [];
  if (block.className === DIALOG_BLOCK) {
    const tags = chunkFields(resource, block).strings("actorTags") ?? [];
    if (tags.length > 0) clues.push({ kind: "conversation", tags, block: ref });
  }
  for (const chunk of ownedChunks(resource, block)) {
    const fields = chunkFields(resource, chunk);
    if (chunk.className === "W3QuestCond_BookHasBeenRead") {
      // Stored as a name; the `Ext` variant stores it as an item struct.
      const item = chunk.properties["bookName"];
      if (typeof item === "string" && item !== "")
        clues.push({ kind: "readable", item, from: "book", block: ref });
    } else if (chunk.className === "W3QuestCond_BookHasBeenReadExt") {
      const item = fields.struct("bookName")?.string("itemName");
      if (item !== undefined && item !== "") {
        clues.push({ kind: "readable", item, from: "book", block: ref });
      }
    } else if (chunk.className === "CQuestActorCondition" && fields.string("actorTag") === PLAYER) {
      const check = fields.chunk("checkType");
      const has = check === undefined ? undefined : resource.chunks[check];
      const hasFields = has?.className === "CQCHasItem" ? chunkFields(resource, has) : undefined;
      const item = hasFields?.string("item");
      // "Fewer than" or "at most" holds with none of the item, so it asks for no item.
      const lacks = ["CF_Less", "CF_LessEqual"].includes(hasFields?.string("compareFunc") ?? "");
      if (item !== undefined && item !== "" && !lacks) {
        clues.push({ kind: "readable", item, from: "item", block: ref });
      }
    } else if (TRIGGER_CONDITIONS.includes(chunk.className)) {
      const tag = fields.string("triggerTag");
      // Only the player entering or being inside the area starts a quest there.
      const subject = fields.string("tag");
      const player =
        fields.boolean("isInside") !== false &&
        fields.boolean("onAreaEntry") !== false &&
        (subject === undefined || subject === "" || subject === PLAYER);
      if (tag !== undefined && tag !== "" && player) {
        clues.push({ kind: "trigger-area", tag, block: ref });
      }
    }
  }
  return clues;
}

/**
 * The clues of a walk without the items held when a book read there is placed (`placed`): the
 * scavenger hunts start at every chest with one of their diagrams, and their journal says the same
 * with less clutter. An item counts when no book is placed.
 */
export function preferBooks(
  clues: ReadonlyArray<StartClue>,
  placed: (item: string) => boolean,
): ReadonlyArray<StartClue> {
  const read = clues.some(
    (clue) => clue.kind === "readable" && clue.from === "book" && placed(clue.item),
  );
  return read ? clues.filter((clue) => clue.kind !== "readable" || clue.from === "book") : clues;
}

/** The blocks at the first distance back from `starts` where `found` gives anything, with what it gives. */
function nearestBack<T>(
  graphs: QuestGraphs,
  starts: ReadonlyArray<string>,
  found: (key: string) => ReadonlyArray<T>,
  passes: (key: string) => boolean = () => true,
): ReadonlyArray<T> {
  const seen = new Set(starts);
  const tried = new Set(starts);
  let frontier: ReadonlyArray<GraphPlace> = starts.map((key) => ({ key, callers: [] }));
  for (let depth = 0; frontier.length > 0 && depth < MAX_WALK_DEPTH; depth++) {
    const hits: Array<T> = [];
    const next: Array<GraphPlace> = [];
    for (const place of frontier.toSorted(Order.mapInput(Order.String, placeId))) {
      for (const back of previousPlaces(graphs, place)) {
        if (seen.has(placeId(back))) continue;
        seen.add(placeId(back));
        if (!passes(back.key)) continue;
        if (!tried.has(back.key)) hits.push(...found(back.key));
        tried.add(back.key);
        next.push(back);
      }
    }
    if (hits.length > 0) return hits;
    frontier = next;
  }
  return [];
}

/**
 * For each quest of `questGuids`, what the nearest graph blocks before its
 * first activation say (docs/data-sources.md, Quests, part Where a quest
 * starts): walking back over the connections from every block that activates
 * one of its entries, never through a block of its own, the first distance
 * where a block reads a book, holds an item, waits for a trigger area, starts
 * a conversation or succeeds another quest gives the clues; a second walk
 * finds the predecessors, the first distance where a block succeeds another
 * quest. A block from which a walk back meets the quest's own blocks again is
 * mid-quest and does not count. A clue whose tag or item starts with the code
 * of another quest and not one of this quest's (`codes`) belongs to that quest
 * and is dropped.
 */
export function readStartWalks(
  graphs: QuestGraphs,
  questGuids: ReadonlySet<string>,
  codes: ReadonlyMap<string, ReadonlyArray<string>> = new Map(),
): ReadonlyMap<string, QuestWalk> {
  const allCodes = new Set([...codes.values()].flat());
  const foreign = (quest: string, clue: StartClue): boolean => {
    const own = codes.get(quest) ?? [];
    return clueNames(clue).every((name) => {
      const code = questCode(name);
      return code !== undefined && allCodes.has(code) && !own.includes(code);
    });
  };
  const own = new Map<string, Set<string>>();
  const ownerOf = new Map<string, ReadonlySet<string>>();
  const succeeds = new Map<string, string>();
  const activations = new Map<string, Array<string>>();
  for (const [path, { resource }] of graphs.files) {
    for (const chunk of resource.chunks) {
      const key = blockKey(path, chunk.index);
      if (graphs.block(key) === undefined) continue;
      const quests = questsOf(resource, chunk, questGuids);
      if (quests === undefined) continue;
      ownerOf.set(key, quests);
      for (const quest of quests) {
        const blocks = own.get(quest) ?? new Set<string>();
        own.set(quest, blocks);
        blocks.add(key);
      }
      if (chunk.className !== JOURNAL_QUEST_BLOCK) continue;
      const sockets = new Set(graphs.previous(key).map((edge) => edge.socket));
      const entry = journalPathAt(resource, chunk.properties["questEntry"]);
      const root = entry === undefined ? undefined : lastGuidOf(resource, entry);
      if (sockets.has("Success") && root !== undefined && questGuids.has(root)) {
        succeeds.set(key, root);
      }
      if (sockets.has("Activate")) {
        for (const quest of quests)
          activations.set(quest, [...(activations.get(quest) ?? []), key]);
      }
    }
  }
  const walks = new Map<string, QuestWalk>();
  for (const quest of [...questGuids].toSorted(Order.String)) {
    const blocks = own.get(quest) ?? new Set<string>();
    const downstream = (key: string): boolean => {
      const seen = new Set([key]);
      let frontier: ReadonlyArray<GraphPlace> = [{ key, callers: [] }];
      while (frontier.length > 0 && seen.size < MAX_DOWNSTREAM_BLOCKS) {
        const next: Array<GraphPlace> = [];
        for (const each of frontier) {
          for (const back of previousPlaces(graphs, each)) {
            if (blocks.has(back.key)) return true;
            if (seen.has(placeId(back))) continue;
            seen.add(placeId(back));
            next.push(back);
          }
        }
        frontier = next;
      }
      return false;
    };
    type Hit =
      | StartClue
      | { readonly kind: "after"; readonly quest: string; readonly block: GraphRef };
    const hits = nearestBack<Hit>(
      graphs,
      activations.get(quest) ?? [],
      (key) => {
        const block = graphs.block(key);
        const ref = refOf(graphs, key);
        if (block === undefined || ref === undefined) return [];
        const other = succeeds.get(key);
        const found: ReadonlyArray<Hit> = [
          ...cluesOf(block.file.resource, block.chunk, ref).filter((clue) => !foreign(quest, clue)),
          ...(other !== undefined && other !== quest
            ? [{ kind: "after" as const, quest: other, block: ref }]
            : []),
        ];
        return found.length > 0 && !downstream(key) ? found : [];
      },
      (key) => !blocks.has(key),
    );
    const clues = hits.flatMap((hit) => (hit.kind === "after" ? [] : [hit]));
    // Its own walk: a clue nearer than the predecessor would otherwise hide it.
    const succeeded = nearestBack(
      graphs,
      activations.get(quest) ?? [],
      (key) => {
        const other = succeeds.get(key);
        const ref = refOf(graphs, key);
        return other === undefined || other === quest || ref === undefined || downstream(key)
          ? []
          : [{ quest: other, block: ref }];
      },
      (key) => !blocks.has(key),
    );
    const after = new Map<string, GraphRef>();
    for (const hit of succeeded) {
      if (!after.has(hit.quest)) after.set(hit.quest, hit.block);
    }
    if (clues.length > 0 || after.size > 0) {
      walks.set(quest, {
        clues: clues.toSorted(Order.mapInput(byFileChunk, (clue: StartClue) => clue.block)),
        after: [...after]
          .toSorted(Order.mapInput(Order.String, ([guid]: readonly [string, GraphRef]) => guid))
          .map(([guid, block]) => ({ quest: guid, block })),
      });
    }
  }
  return walks;
}

const QUEST_START_BLOCK = "CQuestStartBlock";

/**
 * For each quest of `questGuids`, the fewest connections from a quest graph's start block to a
 * block that activates one of its entries. It orders two journals of one title that no success
 * links: the game's mq7006 activates "There Can Be Only One" part 1 at step 13 and part 2 at 14.
 */
export function readActivationSteps(
  graphs: QuestGraphs,
  questGuids: ReadonlySet<string>,
): ReadonlyMap<string, number> {
  const roots: Array<string> = [];
  const activates = new Map<string, ReadonlySet<string>>();
  for (const [path, { resource }] of graphs.files) {
    for (const chunk of resource.chunks) {
      const key = blockKey(path, chunk.index);
      if (graphs.block(key) === undefined) continue;
      if (chunk.className === QUEST_START_BLOCK) roots.push(key);
      if (chunk.className !== JOURNAL_QUEST_BLOCK) continue;
      if (!graphs.previous(key).some(({ socket }) => socket === "Activate")) continue;
      const quests = questsOf(resource, chunk, questGuids);
      if (quests !== undefined) activates.set(key, quests);
    }
  }
  const steps = new Map<string, number>();
  const seen = new Set(roots);
  let frontier: ReadonlyArray<GraphPlace> = roots.map((key) => ({ key, callers: [] }));
  for (let step = 1; frontier.length > 0; step++) {
    const next: Array<GraphPlace> = [];
    for (const place of frontier) {
      for (const to of nextPlaces(graphs, place)) {
        if (seen.has(placeId(to))) continue;
        seen.add(placeId(to));
        next.push(to);
        for (const quest of activates.get(to.key) ?? []) {
          if (!steps.has(quest)) steps.set(quest, step);
        }
      }
    }
    frontier = next;
  }
  return steps;
}

const PHASE_INPUT_BLOCK = "CQuestPhaseInputBlock";

/** The GUIDs of the `CJournalPath` chain at `path`, `guid` then `child`, up to 16 links. */
function guidsOf(resource: Resource, path: Cr2wChunk): ReadonlyArray<string> {
  const guids: Array<string> = [];
  let link: Cr2wChunk | undefined = path;
  for (let count = 0; link !== undefined && count < MAX_PATH_LINKS; count++) {
    const fields = chunkFields(resource, link);
    const guid = fields.string("guid");
    if (guid !== undefined) guids.push(guid);
    const child = fields.chunk("child");
    const next = child === undefined ? undefined : resource.chunks[child];
    link = next?.className === JOURNAL_PATH ? next : undefined;
  }
  return guids;
}

/**
 * For each quest of `questGuids`, the depth in its home graph of each journal entry below the quest
 * that a block activates, by the entry's GUID (docs/data-sources.md, Objective play order): the
 * longest path from the top-level start or input blocks, over the connections left once a
 * depth-first walk drops the ones that close a loop, to the deepest block that activates it. The home graph is the file that activates
 * most of the quest's entries; the walk stays in it and in the graphs it plays, so another quest's
 * graph never offers a shortcut. A chain that does not name its quest is the quest of the one
 * journal that holds the entry (`owners`).
 */
export function readObjectiveSteps(
  graphs: QuestGraphs,
  questGuids: ReadonlySet<string>,
  owners: ReadonlyMap<string, string> = new Map(),
): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const fileOf = (key: string): string => key.slice(0, key.lastIndexOf("#"));
  // Quest, then entry, to the blocks that activate it.
  const activations = new Map<string, Map<string, Array<string>>>();
  for (const [path, { resource }] of graphs.files) {
    for (const chunk of resource.chunks) {
      if (chunk.className !== JOURNAL_QUEST_BLOCK) continue;
      const key = blockKey(path, chunk.index);
      if (graphs.block(key) === undefined) continue;
      if (!graphs.previous(key).some(({ socket }) => socket === "Activate")) continue;
      const entryPath = journalPathAt(resource, chunk.properties["questEntry"]);
      const guids = entryPath === undefined ? [] : guidsOf(resource, entryPath);
      const entry = guids.at(-1);
      const quest =
        guids.find((guid) => questGuids.has(guid)) ??
        (entry === undefined ? undefined : owners.get(entry));
      if (quest === undefined || entry === undefined || entry === quest) continue;
      const entries = activations.get(quest) ?? new Map<string, Array<string>>();
      activations.set(quest, entries);
      entries.set(entry, [...(entries.get(entry) ?? []), key]);
    }
  }
  const plays = new Map<string, Set<string>>();
  for (const path of graphs.files.keys()) {
    for (const player of graphs.playedBy(path)) {
      const played = plays.get(fileOf(player)) ?? new Set<string>();
      plays.set(fileOf(player), played.add(path));
    }
  }
  const steps = new Map<string, ReadonlyMap<string, number>>();
  for (const [quest, entries] of [...activations].toSorted(([a], [b]) => Order.String(a, b))) {
    const perFile = new Map<string, number>();
    for (const blocks of entries.values()) {
      for (const key of blocks) perFile.set(fileOf(key), (perFile.get(fileOf(key)) ?? 0) + 1);
    }
    const home = [...perFile].toSorted(
      ([a, countA], [b, countB]) => countB - countA || Order.String(a, b),
    )[0]?.[0];
    const file = home === undefined ? undefined : graphs.files.get(home);
    if (home === undefined || file === undefined) continue;
    const allowed = new Set([home]);
    for (let frontier = [home]; frontier.length > 0;) {
      const next: Array<string> = [];
      for (const path of frontier) {
        for (const played of plays.get(path) ?? []) {
          if (!allowed.has(played)) {
            allowed.add(played);
            next.push(played);
          }
        }
      }
      frontier = next;
    }
    const { resource } = file;
    const top = topGraph(resource);
    const seeds = resource.chunks
      .filter(
        (chunk) =>
          (chunk.className === QUEST_START_BLOCK || chunk.className === PHASE_INPUT_BLOCK) &&
          graphOf(resource, chunk) === top,
      )
      .map((chunk) => blockKey(home, chunk.index))
      .filter((key) => graphs.block(key) !== undefined);
    // A walk's places, by `placeId`: a shared graph played twice is walked once for each play.
    const places = new Map<string, GraphPlace>(seeds.map((key) => [key, { key, callers: [] }]));
    const nextOf = (id: string): ReadonlyArray<string> =>
      nextPlaces(graphs, places.get(id) ?? { key: id, callers: [] })
        .filter((to) => allowed.has(fileOf(to.key)))
        .map((to) => {
          places.set(placeId(to), to);
          return placeId(to);
        });
    // Depth-first from the seeds: a connection to a block still on the walk closes a loop and is
    // dropped; the finish order, reversed, is a topological order of the rest.
    const state = new Map<string, "open" | "done">();
    const forward = new Map<string, Array<string>>();
    const finished: Array<string> = [];
    for (const seed of seeds) {
      if (state.has(seed)) continue;
      state.set(seed, "open");
      const stack: Array<{ key: string; next: ReadonlyArray<string>; at: number }> = [
        { key: seed, next: nextOf(seed), at: 0 },
      ];
      for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
        const to = top.next[top.at++];
        if (to === undefined) {
          state.set(top.key, "done");
          finished.push(top.key);
          stack.pop();
          continue;
        }
        const seen = state.get(to);
        if (seen === "open") continue;
        forward.set(top.key, [...(forward.get(top.key) ?? []), to]);
        if (seen === undefined) {
          state.set(to, "open");
          stack.push({ key: to, next: nextOf(to), at: 0 });
        }
      }
    }
    const depth = new Map(seeds.map((key) => [key, 0]));
    for (const key of finished.toReversed()) {
      const at = depth.get(key) ?? 0;
      for (const to of forward.get(key) ?? []) depth.set(to, Math.max(depth.get(to) ?? 0, at + 1));
    }
    const deepestAt = new Map<string, number>();
    for (const [id, at] of depth) {
      const key = places.get(id)?.key ?? id;
      deepestAt.set(key, Math.max(deepestAt.get(key) ?? 0, at));
    }
    const reached = new Map<string, number>();
    for (const [entry, blocks] of entries) {
      const deepest = Math.max(-1, ...blocks.map((key) => deepestAt.get(key) ?? -1));
      if (deepest >= 0) reached.set(entry, deepest);
    }
    if (reached.size > 0) steps.set(quest, reached);
  }
  return steps;
}

/** Each block that activates a community story phase, to the communities and phases it activates. */
export function readPhaseSetters(
  graphs: QuestGraphs,
): ReadonlyMap<string, ReadonlyArray<{ readonly community: string; readonly phase: string }>> {
  const setters = new Map<string, ReadonlyArray<{ community: string; phase: string }>>();
  for (const [path, { resource }] of graphs.files) {
    for (const chunk of resource.chunks) {
      if (chunk.className !== PHASE_SETTER) continue;
      const set = chunkFields(resource, chunk)
        .chunks("spawnsets")
        .flatMap((index) => {
          const spawnset = resource.chunks[index];
          if (spawnset?.className !== ACTIVATE_PHASE) return [];
          const fields = chunkFields(resource, spawnset);
          const community = fields.importPath("spawnset");
          return community === undefined
            ? []
            : [{ community, phase: fields.string("phase") ?? "" }];
        });
      if (set.length > 0) setters.set(blockKey(path, chunk.index), set);
    }
  }
  return setters;
}

/**
 * The story phase the nearest phase setter before `block` activates for one
 * of `communities`, walking back over the connections; among setters at one
 * distance, the first by file and chunk. `undefined` when none is found.
 */
export function storyPhaseBefore(
  graphs: QuestGraphs,
  setters: ReturnType<typeof readPhaseSetters>,
  block: GraphRef,
  communities: ReadonlySet<string>,
): StoryPhaseRef | undefined {
  const hits = nearestBack(graphs, [blockKey(block.depotPath, block.chunk)], (key) => {
    const ref = refOf(graphs, key);
    return ref === undefined
      ? []
      : (setters.get(key) ?? [])
          .filter(({ community }) => communities.has(community))
          .map(({ community, phase }) => ({ community, phase, setter: ref }));
  });
  return hits.toSorted(Order.mapInput(byFileChunk, (hit: StoryPhaseRef) => hit.setter))[0];
}
