import { Order } from "effect";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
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
}

/** A marker the attribution rule gives no quest. */
export interface UnattributedMarker {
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

const QUEST_GRAPH = "CQuestGraph";
const SCRIPT_BLOCK = "CQuestScriptBlock";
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

/** The marker kind and tag of a script block, or `undefined` when it is no marker. */
function markerOf(
  resource: Resource,
  block: Cr2wChunk,
): { readonly marker: StartMarker["marker"]; readonly tag: string } | undefined {
  const fields = chunkFields(resource, block);
  const functionName = fields.string("functionName");
  if (functionName === "EnableDynamicMappin") {
    const parameters = parametersOf(fields);
    const type = parameters.get("type")?.string("value");
    const tag = parameters.get("tag")?.string("value");
    return parameters.get("enable")?.boolean("value") === true &&
      (type === undefined || type.includes("QuestAvailable")) &&
      tag !== undefined
      ? { marker: "quest-available", tag }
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

/** Each graph of `resource` to the quests of `questGuids` its referring chunks name. */
function graphQuests(
  resource: Resource,
  questGuids: ReadonlySet<string>,
): ReadonlyMap<number, ReadonlySet<string>> {
  const questsByGraph = new Map<number, Set<string>>();
  for (const chunk of resource.chunks) {
    const quests =
      chunk.className === JOURNAL_PATH ? undefined : questsOf(resource, chunk, questGuids);
    if (quests === undefined) {
      continue;
    }
    for (const graph of scopeOf(resource, chunk)) {
      const named = questsByGraph.get(graph) ?? new Set<string>();
      questsByGraph.set(graph, named);
      for (const quest of quests) {
        named.add(quest);
      }
    }
  }
  return questsByGraph;
}

/**
 * The quests a chunk of `resource` belongs to by the rule of `scanFile`: those its innermost
 * enclosing graph that names any quest of `questGuids` names; `undefined` when no graph does.
 */
export function questAttribution(
  resource: Resource,
  questGuids: ReadonlySet<string>,
): (chunk: Cr2wChunk) => ReadonlySet<string> | undefined {
  const questsByGraph = graphQuests(resource, questGuids);
  return (chunk) => {
    const graph = scopeOf(resource, chunk).find((index) => questsByGraph.has(index));
    return graph === undefined ? undefined : questsByGraph.get(graph);
  };
}

/**
 * The quests a chunk of `resource` belongs to when a reference counts only for the graph that
 * holds it: those of the innermost graph enclosing `chunk` whose own chunks name a quest of
 * `questGuids`. A quest a sibling phase names does not reach the chunk, unlike `questAttribution`.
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
  return (chunk) => {
    const graph = scopeOf(resource, chunk).find((index) => questsByGraph.has(index));
    return graph === undefined ? undefined : questsByGraph.get(graph);
  };
}

/** The markers of one graph file, attributed or not. */
function scanFile(
  resource: Resource,
  bundle: string,
  questGuids: ReadonlySet<string>,
): { readonly markers: Array<StartMarker>; readonly unattributed: Array<UnattributedMarker> } {
  const questsOfChunk = questAttribution(resource, questGuids);
  const markers: Array<StartMarker> = [];
  const unattributed: Array<UnattributedMarker> = [];
  for (const block of resource.chunks) {
    const found = block.className === SCRIPT_BLOCK ? markerOf(resource, block) : undefined;
    if (found === undefined) {
      continue;
    }
    const quests = questsOfChunk(block);
    const [quest] = quests ?? [];
    const at = { depotPath: resource.file, chunk: block.index, tag: found.tag };
    if (quests?.size === 1 && quest !== undefined) {
      markers.push({ quest, marker: found.marker, bundle, ...at });
    } else {
      unattributed.push({
        ...at,
        reason: quests === undefined ? "no-journal-reference" : "ambiguous",
      });
    }
  }
  return { markers, unattributed };
}

/**
 * The start markers of every `.w2quest` and `.w2phase` file of `game`, each
 * given to the quest of `questGuids` that its innermost referring graph names,
 * by the rule of `docs/data-sources.md`, section Quests, part Where a quest
 * starts. A value stored with the wrong type and a loop of parents are corrupt
 * input for that file.
 */
export function readStartMarkers(game: Game, questGuids: ReadonlySet<string>): StartScan {
  const markers: Array<StartMarker> = [];
  const unattributed: Array<UnattributedMarker> = [];
  for (const { bundle, entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    const scanned = scanFile(parseResource(game.read(entry.path), entry.path), bundle, questGuids);
    markers.push(...scanned.markers);
    unattributed.push(...scanned.unattributed);
  }
  return {
    markers: markers.toSorted(byFileChunk),
    unattributed: unattributed.toSorted(byFileChunk),
  };
}
