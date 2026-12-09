import { Order, Predicate } from "effect";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { type StoredFields, chunkFields, isRecord } from "./stored-fields.ts";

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

const byBlock = Order.Struct({ depotPath: Order.String, chunk: Order.Number });

/**
 * The stored parameters of a script block, by `name`, each its variant's
 * fields; the first of two with one name wins. A parameter whose value is an
 * empty variant (`null`) counts as not stored.
 */
function parametersOf(resource: Resource, block: Cr2wChunk): ReadonlyMap<string, StoredFields> {
  const records = chunkFields(resource, block).records("parameters");
  // `records` has checked that the stored value is an array of structs.
  const stored = block.properties["parameters"];
  const parameters = new Map<string, StoredFields>();
  for (const [index, record] of records.entries()) {
    const element: unknown = Array.isArray(stored) ? stored[index] : undefined;
    const name = record.string("name");
    const empty = isRecord(element) && element["value"] === null;
    if (name === undefined || empty || parameters.has(name)) {
      continue;
    }
    const variant = record.struct("value");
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
  const functionName = chunkFields(resource, block).string("functionName");
  if (functionName === "EnableDynamicMappin") {
    const parameters = parametersOf(resource, block);
    const type = parameters.get("type")?.string("value");
    const tag = parameters.get("tag")?.string("value");
    return parameters.get("enable")?.boolean("value") === true &&
      (type === undefined || type.includes("QuestAvailable")) &&
      tag !== undefined
      ? { marker: "quest-available", tag }
      : undefined;
  }
  if (functionName === "AddErrandsToTheNoticeBoard") {
    const parameters = parametersOf(resource, block);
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
  if (!isRecord(value) || !Predicate.isNumber(value["chunk"])) {
    return undefined;
  }
  const target = resource.chunks[value["chunk"]];
  return target?.className === JOURNAL_PATH ? target : undefined;
}

/** The GUIDs of `questGuids` that the chain starting at `path` contains, `guid` then `child`, up to 16 links. */
function questsOfPath(
  resource: Resource,
  path: Cr2wChunk,
  questGuids: ReadonlySet<string>,
): ReadonlyArray<string> {
  const quests: Array<string> = [];
  let link: Cr2wChunk | undefined = path;
  for (let count = 0; link !== undefined && count < MAX_PATH_LINKS; count++) {
    const fields = chunkFields(resource, link);
    const guid = fields.string("guid");
    if (guid !== undefined && questGuids.has(guid)) {
      quests.push(guid);
    }
    const child = fields.chunk("child");
    const next = child === undefined ? undefined : resource.chunks[child];
    link = next?.className === JOURNAL_PATH ? next : undefined;
  }
  return quests;
}

/** The quests of `questGuids` that `chunk` refers to through one of the reference properties. */
function questsOf(
  resource: Resource,
  chunk: Cr2wChunk,
  questGuids: ReadonlySet<string>,
): ReadonlySet<string> {
  const quests = new Set<string>();
  for (const field of REFERENCE_FIELDS) {
    const path = journalPathAt(resource, chunk.properties[field]);
    if (path !== undefined) {
      for (const quest of questsOfPath(resource, path, questGuids)) {
        quests.add(quest);
      }
    }
  }
  return quests;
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

/** The markers of one graph file, attributed or not. */
function scanFile(
  resource: Resource,
  bundle: string,
  questGuids: ReadonlySet<string>,
): { readonly markers: Array<StartMarker>; readonly unattributed: Array<UnattributedMarker> } {
  const references = resource.chunks.flatMap((chunk) => {
    if (chunk.className === JOURNAL_PATH) {
      return [];
    }
    const quests = questsOf(resource, chunk, questGuids);
    return quests.size === 0 ? [] : [{ scope: scopeOf(resource, chunk), quests }];
  });
  const markers: Array<StartMarker> = [];
  const unattributed: Array<UnattributedMarker> = [];
  for (const block of resource.chunks) {
    const found = block.className === SCRIPT_BLOCK ? markerOf(resource, block) : undefined;
    if (found === undefined) {
      continue;
    }
    const at = { depotPath: resource.file, chunk: block.index, tag: found.tag };
    const named = scopeOf(resource, block)
      .map((graph) => references.filter((reference) => reference.scope.includes(graph)))
      .find((referring) => referring.length > 0);
    const quests = new Set(named?.flatMap((reference) => [...reference.quests]));
    const [quest] = quests;
    if (quests.size === 1 && quest !== undefined) {
      markers.push({
        quest,
        marker: found.marker,
        tag: found.tag,
        bundle,
        depotPath: at.depotPath,
        chunk: at.chunk,
      });
    } else {
      unattributed.push({
        ...at,
        reason: named === undefined ? "no-journal-reference" : "ambiguous",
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
  return { markers: markers.toSorted(byBlock), unattributed: unattributed.toSorted(byBlock) };
}
