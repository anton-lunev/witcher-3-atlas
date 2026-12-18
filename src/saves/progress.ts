import { Option, Schema } from "effect";
import {
  type AtlasEntry,
  type GwentCardId,
  ObjectiveId,
  PlaythroughId,
  QuestId,
  RegionId,
  type SavePart,
  SaveSnapshot,
  UnreadPart,
} from "../data/schema.ts";
import {
  gwentProgressKey,
  objectiveProgressKey,
  type Progress,
  questProgressKey,
} from "../state/progress-model.ts";
import { regionOfWorld } from "./worlds.ts";

// Save sync, sections 4 and 8 of docs/superpowers/plans/2026-12-10-save-sync.md.
export const SaveStateSchema = Schema.Literals([
  "known",
  "discovered",
  "active",
  "completed",
  "failed",
]);
// Failed shows as completed with a Failed badge.
export type SaveState = typeof SaveStateSchema.Type;

export const SaveKindSchema = Schema.Literals(["auto", "quick", "manual", "checkpoint", "other"]);
export type SaveKind = typeof SaveKindSchema.Type;

export const SaveLabel = Schema.Struct({
  file: Schema.String,
  size: Schema.Int,
  // File.lastModified
  modified: Schema.Int,
  kind: SaveKindSchema,
  playthrough: PlaythroughId,
  level: Schema.optionalKey(Schema.Int),
  // Absent for a world the atlas doesn't map.
  region: Schema.optionalKey(RegionId),
  saveVersion: Schema.Literals([64, 66, 68]),
  unread: Schema.optionalKey(Schema.Array(UnreadPart)),
  imported: Schema.optionalKey(Schema.Literal(true)),
});
export type SaveLabel = typeof SaveLabel.Type;

export type SaveLabelRead =
  | { readonly _tag: "Read"; readonly label: SaveLabel }
  | { readonly _tag: "Unsupported"; readonly saveVersion: number }
  | { readonly _tag: "NewerGame" }
  | { readonly _tag: "Corrupt" };

export const UnmatchedCounts = Schema.Struct({
  quests: Schema.Int,
  objectives: Schema.Int,
  pins: Schema.Int,
  containers: Schema.Int,
});
export type UnmatchedCounts = typeof UnmatchedCounts.Type;

export const SaveSource = Schema.Struct({
  version: Schema.Literal(1),
  // The build the keys were joined against; another build re-joins from `snapshot`.
  atlasBuild: Schema.String,
  label: SaveLabel,
  syncedAt: Schema.Int,
  // Absent only for a source made from a progress file, which has no save to re-join.
  snapshot: Schema.optionalKey(SaveSnapshot),
  entries: Schema.Record(Schema.String, SaveStateSchema),
  unmatched: UnmatchedCounts,
  player: Schema.optionalKey(
    Schema.Struct({
      region: Schema.optionalKey(RegionId),
      x: Schema.Finite,
      y: Schema.Finite,
      z: Schema.Finite,
      yaw: Schema.Finite,
    }),
  ),
  trackedQuest: Schema.optionalKey(QuestId),
  // known ∪ discovered ∪ disabled, for the filter.
  knownTags: Schema.Array(Schema.String),
  // Quests with any journal entry, for the filter and reveal.
  journalQuests: Schema.Array(QuestId),
  // Keys this save cannot record, so the manual mark decides (owner, 2026-12-12, D1).
  untracked: Schema.optionalKey(Schema.Array(Schema.String)),
  // Keep missing evidence separate from containers the game never tracks.
  unreadContainers: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type SaveSource = typeof SaveSource.Type;

export const SaveChoice = Schema.Union([
  Schema.Struct({ mode: Schema.Literal("latest") }),
  Schema.Struct({ mode: Schema.Literal("manual") }),
  Schema.Struct({
    mode: Schema.Literal("pinned"),
    file: Schema.String,
    modified: Schema.Int,
    size: Schema.Int,
    imported: Schema.optionalKey(Schema.Literal(true)),
  }),
]);
export type SaveChoice = typeof SaveChoice.Type;

// The `file` of the source a progress file's save entries go to; the picker names it.
export const PROGRESS_FILE_SOURCE = "atlas-progress-file";

export const DISCOVERY_PIN_TYPES: ReadonlySet<string> = new Set([
  "RoadSign",
  "Harbor",
  "Entrance",
  "NoticeBoard",
  "NoticeBoardFull",
  "Whetstone",
  "ArmorRepairTable",
  "Teleport",
]);
export const ACTIVITY_PIN_TYPES: ReadonlySet<string> = new Set([
  "BanditCamp",
  "BanditCampfire",
  "BossAndTreasure",
  "MonsterNest",
  "PlaceOfPower",
  "RescuingTown",
  "SpoilsOfWar",
  "Contraband",
  "ContrabandShip",
  "DungeonCrawl",
  "TreasureHuntMappin",
  "InfestedVineyard",
  "Hideout",
]);
export const isSavePinType = (pinType: string): boolean =>
  DISCOVERY_PIN_TYPES.has(pinType) || ACTIVITY_PIN_TYPES.has(pinType);

// A pin the save can give evidence for, under the key its mark is stored by: an activity pin that
// owns a nest's loot is stored under the nest's `container:` key.
export interface SavePin {
  readonly key: string;
  readonly pinType: string;
}

export interface SaveJoinIndex {
  readonly featuresByTag: ReadonlyMap<string, ReadonlyArray<SavePin>>;
  readonly containersByTag: ReadonlyMap<string, string>;
  // A container's key by its opened fact, for the facts no other container shares.
  readonly containersByFact: ReadonlyMap<string, string>;
  // No IdTag or pin can stand in for a missing facts table.
  readonly factOnly: ReadonlySet<string>;
  // Empty for an extract before 2026-12-11, whose herbs carry no IdTags.
  readonly herbsByTag: ReadonlyMap<string, string>;
  readonly quests: ReadonlySet<QuestId>;
  readonly objectives: ReadonlySet<ObjectiveId>;
  readonly cardsByIndex: ReadonlyMap<number, GwentCardId>;
  readonly regionsByWorld: ReadonlyMap<string, RegionId>;
  // Containers without an IdTag, a pin or a unique opened fact.
  readonly untracked: ReadonlySet<string>;
  readonly evidence: (key: string) => boolean;
}

// Feature IDs are `<region>/<pinType>/…`, merchants' too, so a key names its pin type.
// Herbs count only in the regions atlas.json marks `herbTags`: the join and the shown progress
// read the same flag.
export function saveEvidence(entry: Pick<AtlasEntry, "regions">): (key: string) => boolean {
  const herbRegions = new Set<string>(
    entry.regions.flatMap(({ id, herbTags }) => (herbTags === true ? [id] : [])),
  );
  return (key) => {
    const colon = key.indexOf(":");
    const kind = key.slice(0, colon);
    if (kind === "quest" || kind === "objective" || kind === "container" || kind === "gwent") {
      return true;
    }
    if (kind !== "feature") return false;
    const slash = key.indexOf("/", colon + 1);
    const end = key.indexOf("/", slash + 1);
    if (slash === -1 || end === -1) return false;
    const pinType = key.slice(slash + 1, end);
    if (pinType === "W3Herb") return herbRegions.has(key.slice(colon + 1, slash));
    return isSavePinType(pinType);
  };
}

const KIND_PREFIXES: ReadonlyArray<readonly [string, SaveKind]> = [
  ["AutoSave_", "auto"],
  ["QuickSave_", "quick"],
  ["ManualSave_", "manual"],
  ["CheckPoint_", "checkpoint"],
];
export const saveKindOf = (file: string): SaveKind =>
  KIND_PREFIXES.find(([prefix]) => file.startsWith(prefix))?.[1] ?? "other";

const RANK: Readonly<Record<SaveState, number>> = {
  known: 0,
  discovered: 1,
  active: 2,
  completed: 3,
  failed: 4,
};

const questId = Schema.decodeSync(QuestId);
const objectiveId = Schema.decodeSync(ObjectiveId);

const STATUS_STATE = {
  inactive: undefined,
  active: "active",
  success: "completed",
  failed: "failed",
} as const;

type SaveFile = Pick<File, "name" | "size" | "lastModified">;

export const baseLabel = (file: SaveFile, imported = false) => ({
  file: file.name,
  size: file.size,
  modified: file.lastModified,
  kind: saveKindOf(file.name),
  ...(imported ? { imported: true as const } : {}),
});

export function labelOf(
  snapshot: SaveSnapshot,
  file: SaveFile,
  index: Pick<SaveJoinIndex, "regionsByWorld">,
): SaveLabel {
  return completeLabel(baseLabel(file), snapshot, index);
}

function completeLabel(
  label: Omit<SaveLabel, "playthrough" | "level" | "region" | "saveVersion">,
  snapshot: SaveSnapshot,
  index: Pick<SaveJoinIndex, "regionsByWorld">,
): SaveLabel {
  const region = regionOfWorld(index.regionsByWorld, snapshot.world);
  const level = snapshot.player?.level;
  // Picked field by field: a stored label passed for a re-join still carries the old region.
  const { file, size, modified, kind, imported } = label;
  return {
    file,
    size,
    modified,
    kind,
    ...(imported === undefined ? {} : { imported }),
    playthrough: snapshot.playthrough,
    ...(level === undefined ? {} : { level }),
    ...(region === undefined ? {} : { region }),
    saveVersion: snapshot.saveVersion,
    ...(snapshot.unread === undefined ? {} : { unread: snapshot.unread }),
  };
}

// Only depths two and four can match. A fifth distinct GUID rules out both, even in a cycle.
export function journalChains(
  journal: NonNullable<SaveSnapshot["journal"]>,
): Map<string, ReadonlyArray<string>> {
  const parents = new Map<string, string | undefined>();
  for (const { guid, parent } of journal) parents.set(guid, parent);
  const chains = new Map<string, ReadonlyArray<string>>();
  const path: string[] = [];
  for (const guid of parents.keys()) {
    path.length = 0;
    let current: string | undefined = guid;
    while (current !== undefined && path.length <= 4 && !path.includes(current)) {
      path.push(current);
      current = parents.get(current);
    }
    if (path.length === 2 || path.length === 4) chains.set(guid, path.toReversed());
  }
  return chains;
}

export function joinSnapshot(
  snapshot: SaveSnapshot,
  label: Omit<SaveLabel, "playthrough" | "level" | "region" | "saveVersion">,
  index: SaveJoinIndex,
  atlasBuild: string,
  syncedAt: number = Date.now(),
): SaveSource {
  const entries: Record<string, SaveState> = {};
  const put = (key: string, state: SaveState | undefined): void => {
    if (state === undefined || !index.evidence(key)) return;
    const current = entries[key];
    if (current === undefined || RANK[state] > RANK[current]) entries[key] = state;
  };
  const unmatched = { quests: 0, objectives: 0, pins: 0, containers: 0 };

  // A save names no entry's class, so a quest is an entry in a group that holds a known quest,
  // and an objective sits two levels below its quest, as in the game's .journal files.
  const journal = snapshot.journal ?? [];
  const chains = journalChains(journal);
  const questOf = (guid: string | undefined): QuestId | undefined => {
    const id = guid === undefined ? undefined : questId(guid);
    return id !== undefined && index.quests.has(id) ? id : undefined;
  };
  const objectiveOf = (chain: ReadonlyArray<string>): ObjectiveId =>
    objectiveId(`${chain[1]}/${chain[3]}`);
  const questGroups = new Set<string>();
  const phases = new Set<string>();
  const journalQuests = new Set<QuestId>();
  for (const { guid } of journal) {
    const chain = chains.get(guid) ?? [];
    if (chain.length === 2 && questOf(guid) !== undefined && chain[0] !== undefined) {
      questGroups.add(chain[0]);
    }
    if (chain.length === 4 && index.objectives.has(objectiveOf(chain)) && chain[2] !== undefined) {
      phases.add(chain[2]);
    }
  }
  // A damaged save can repeat a GUID: its states all count, its absence from the atlas once.
  const counted = new Set<string>();
  const once = (guid: string): boolean => {
    if (counted.has(guid)) return false;
    counted.add(guid);
    return true;
  };
  for (const { guid, status } of journal) {
    const chain = chains.get(guid) ?? [];
    if (chain[0] === undefined || !questGroups.has(chain[0])) continue;
    const state = STATUS_STATE[status];
    if (chain.length === 2) {
      const quest = questOf(guid);
      if (quest === undefined) unmatched.quests += Number(once(guid));
      else {
        journalQuests.add(quest);
        put(questProgressKey(quest), state);
      }
    } else if (chain.length === 4) {
      const objective = objectiveOf(chain);
      if (index.objectives.has(objective)) put(objectiveProgressKey(objective), state);
      // A phase is known through a known objective. An unknown quest's entries cannot be told
      // objectives from descriptions, so they are left out and the quest counts once.
      else if (phases.has(chain[2] ?? "")) unmatched.objectives += Number(once(guid));
    }
  }

  const known = new Set(snapshot.known);
  const discovered = new Set(snapshot.discovered);
  const disabled = new Set(snapshot.disabled);
  const knownTags = new Set([...known, ...discovered, ...disabled]);
  for (const tag of knownTags) {
    const pins = index.featuresByTag.get(tag);
    if (pins === undefined) {
      unmatched.pins += 1;
      continue;
    }
    for (const { key, pinType } of pins) {
      if (ACTIVITY_PIN_TYPES.has(pinType)) {
        put(
          key,
          disabled.has(tag)
            ? "completed"
            : discovered.has(tag)
              ? "discovered"
              : known.has(tag)
                ? "known"
                : undefined,
        );
      } else if (discovered.has(tag)) put(key, "discovered");
    }
  }

  // Without herb IdTags the herbs among the opened tags can't be told apart, so none count.
  const herbsTagged = index.herbsByTag.size > 0;
  for (const tag of new Set(snapshot.opened)) {
    const key = index.containersByTag.get(tag) ?? index.herbsByTag.get(tag);
    if (key !== undefined) put(key, "completed");
    else if (herbsTagged) unmatched.containers += 1;
  }
  // The list misses some opened containers that set their fact (Container loot, Opened facts).
  for (const fact of snapshot.facts ?? []) {
    const key = index.containersByFact.get(fact);
    if (key !== undefined) put(key, "completed");
  }

  for (const [cardIndex, copies] of snapshot.gwent ?? []) {
    const card = index.cardsByIndex.get(cardIndex);
    if (card !== undefined && copies > 0) put(gwentProgressKey(card), "completed");
  }

  const full = completeLabel(label, snapshot, index);
  const { player } = snapshot;
  const tracked = questOf(snapshot.trackedQuest);
  return {
    version: 1,
    atlasBuild,
    label: full,
    syncedAt,
    snapshot,
    entries,
    unmatched,
    ...(player === undefined
      ? {}
      : {
          player: {
            ...(full.region === undefined ? {} : { region: full.region }),
            x: player.x,
            y: player.y,
            z: player.z,
            yaw: player.yaw,
          },
        }),
    ...(tracked === undefined ? {} : { trackedQuest: tracked }),
    knownTags: [...knownTags].sort(),
    journalQuests: [...journalQuests].sort(),
    ...trackingKeys({ snapshot, label: full, entries }, index),
  };
}

// A save state as the stored progress enum has it: failed reads as completed (ruling B2).
const shownState = (state: SaveState) => (state === "failed" ? "completed" : state);

// The keys a source can record: the tracked kinds, less the keys the data gives no save tag
// (owner, 2026-12-12, D1: the save decides only what it can record).
const recordedBy = new WeakMap<
  SaveSource,
  {
    readonly evidence: (key: string) => boolean;
    readonly records: (key: string) => boolean;
    readonly unknown?: (key: string) => boolean;
  }
>();
function trackingOf(source: SaveSource, evidence: (key: string) => boolean) {
  const last = recordedBy.get(source);
  if (last?.evidence === evidence) return last;
  const untracked = new Set(source.untracked);
  const unread = unreadParts(source);
  const containers = new Set(source.unreadContainers);
  // A retained active quest or known pin cannot disprove a manual mark on an unread part.
  const missing = (key: string) =>
    containers.has(key) ||
    (missingPart(unread, key) &&
      (source.snapshot !== undefined || !confirmsFind(source.entries[key])));
  const records = (key: string) =>
    evidence(key) && !untracked.has(key) && (unread.size === 0 || !missing(key));
  const partial =
    unread.has("journal") ||
    unread.has("gwent") ||
    unread.has("mapPins") ||
    unread.has("containers") ||
    containers.size > 0;
  const tracking = {
    evidence,
    records,
    ...(partial ? { unknown: (key: string) => evidence(key) && missing(key) } : {}),
  };
  recordedBy.set(source, tracking);
  return tracking;
}

export const recordable = (source: SaveSource, evidence: (key: string) => boolean) =>
  trackingOf(source, evidence).records;

// While a save is active, a key it can record shows the save's state, and no entry when the save
// lacks it; the manual mark there is hidden, not deleted.
export function showProgress(
  manual: Progress,
  source: SaveSource | undefined,
  choice: SaveChoice,
  evidence: (key: string) => boolean,
): Progress {
  if (choice.mode === "manual" || source === undefined) return manual;
  const { records, unknown } = trackingOf(source, evidence);
  const entries = untracked(manual, records);
  for (const [key, state] of Object.entries(source.entries)) {
    if (records(key)) entries[key] = { save: { source: "save", state: shownState(state) } };
  }
  return { version: 1, entries, ...(unknown && { unknown }) };
}

const untracked = (manual: Progress, evidence: (key: string) => boolean) => {
  const entries: Record<string, Progress["entries"][string]> = {};
  for (const [key, entry] of Object.entries(manual.entries)) {
    if (!evidence(key)) entries[key] = entry;
  }
  return entries;
};

// While the stored source is still being read, save-tracked keys show nothing yet, so no manual
// mark shows and then flips once the source arrives.
export const showProgressLoading = (
  manual: Progress,
  choice: SaveChoice,
  evidence: (key: string) => boolean,
): Progress =>
  choice.mode === "manual" ? manual : { version: 1, entries: untracked(manual, evidence) };

export const savedStateOf = (source: SaveSource | undefined, key: string): SaveState | undefined =>
  source?.entries[key];

export const failedOf = (source: SaveSource | undefined, key: string): boolean =>
  savedStateOf(source, key) === "failed";

export const decodeLabel = Schema.decodeUnknownOption(SaveLabel);
const encodeLabel = Schema.encodeSync(SaveLabel);
const playthroughId = Schema.decodeSync(PlaythroughId);

type StoredSave = NonNullable<Progress["entries"][string]["save"]>["state"];
const fromStored = (state: StoredSave): SaveState => (state === "disabled" ? "completed" : state);

// Export writes both sources in the version 1 format; failed travels as completed.
export function progressFileOf(
  manual: Progress,
  source: SaveSource | undefined,
  atlasBuild: string,
) {
  const entries: Record<string, Progress["entries"][string]> = {};
  for (const [key, entry] of Object.entries(manual.entries)) {
    if (entry.manual !== undefined) entries[key] = { manual: entry.manual };
  }
  for (const [key, state] of Object.entries(source?.entries ?? {})) {
    entries[key] = { ...entries[key], save: { source: "save", state: shownState(state) } };
  }
  return {
    version: 1,
    entries,
    atlasBuild,
    ...(source === undefined ? {} : { save: encodeLabel(source.label) }),
  } as const;
}

// A progress file's manual marks go to atlas.progress, its save entries to a source of their own.
export function splitProgress(incoming: Progress): {
  readonly manual: Progress;
  readonly save: Readonly<Record<string, SaveState>>;
} {
  const manual: Record<string, Progress["entries"][string]> = {};
  const save: Record<string, SaveState> = {};
  for (const [key, entry] of Object.entries(incoming.entries)) {
    if (entry.manual !== undefined) manual[key] = { manual: entry.manual };
    if (entry.save !== undefined) save[key] = fromStored(entry.save.state);
  }
  return { manual: { version: 1, entries: manual }, save };
}

export const isProgressFileSource = (source: SaveSource): boolean =>
  source.label.file === PROGRESS_FILE_SOURCE;

// A progress file has no snapshot to re-join. Replace keeps only earlier states at unread keys.
export function progressFileSource(options: {
  readonly save: Readonly<Record<string, SaveState>>;
  readonly label: unknown;
  readonly previous: SaveSource | undefined;
  readonly replace: boolean;
  readonly index?: SaveJoinIndex | undefined;
  readonly atlasBuild: string;
  readonly now: number;
}): SaveSource {
  const { previous } = options;
  const incoming = Option.getOrUndefined(decodeLabel(options.label));
  const label = incoming ?? previous?.label;
  // Merge keeps the higher state, so an old backup never lowers progress (owner, 2026-12-12, D2).
  const entries: Record<string, SaveState> = options.replace ? {} : { ...previous?.entries };
  if (options.replace && previous && incoming?.unread?.length) {
    const preserve = preserveUnread(unreadParts({ label: incoming }), options.index);
    for (const [key, state] of Object.entries(previous.entries)) {
      if (preserve(key)) entries[key] = state;
    }
  }
  for (const [key, state] of Object.entries(options.save)) {
    const had = entries[key];
    if (had === undefined || RANK[state] > RANK[had]) entries[key] = state;
  }
  const journalQuests = Object.keys(entries).flatMap((key) =>
    key.startsWith("quest:") ? [questId(key.slice("quest:".length))] : [],
  );
  const source: SaveSource = {
    version: 1,
    atlasBuild: options.atlasBuild,
    label: {
      file: PROGRESS_FILE_SOURCE,
      size: 0,
      modified: options.now,
      kind: "other",
      playthrough: label?.playthrough ?? playthroughId(""),
      ...(label?.level === undefined ? {} : { level: label.level }),
      saveVersion: label?.saveVersion ?? 68,
      ...(incoming?.unread === undefined ? {} : { unread: incoming.unread }),
      imported: true,
    },
    syncedAt: options.now,
    entries,
    unmatched: { quests: 0, objectives: 0, pins: 0, containers: 0 },
    knownTags: [],
    journalQuests: journalQuests.sort(),
  };
  return options.index ? fillUntracked(source, options.index) : source;
}

export const unreadParts = ({ snapshot, label }: Pick<SaveSource, "snapshot" | "label">) =>
  new Set((snapshot?.unread ?? label.unread)?.map(({ part }) => part));

function missingPart(unread: ReadonlySet<SavePart>, key: string) {
  if (key.startsWith("quest:") || key.startsWith("objective:")) return unread.has("journal");
  if (key.startsWith("gwent:")) return unread.has("gwent");
  return (
    key.startsWith("feature:") && unread.has(key.includes("/W3Herb/") ? "containers" : "mapPins")
  );
}

type ContainerIndex = Pick<SaveJoinIndex, "featuresByTag" | "containersByTag" | "containersByFact">;

function missingContainers(unread: ReadonlySet<SavePart>, index: ContainerIndex) {
  const keys = new Set<string>();
  if (unread.has("mapPins")) {
    for (const group of index.featuresByTag.values()) {
      for (const { key } of group) if (key.startsWith("container:")) keys.add(key);
    }
  }
  if (unread.has("containers")) for (const key of index.containersByTag.values()) keys.add(key);
  if (unread.has("facts")) for (const key of index.containersByFact.values()) keys.add(key);
  return keys;
}

export function preserveUnread(unread: ReadonlySet<SavePart>, index: SaveJoinIndex | undefined) {
  const containers = index && missingContainers(unread, index);
  return (key: string) =>
    index?.evidence(key) !== false && (missingPart(unread, key) || containers?.has(key) === true);
}

export const needsContainerKeys = (unread: ReadonlySet<SavePart>) =>
  unread.has("containers") || unread.has("mapPins") || unread.has("facts");

type TrackingIndex = ContainerIndex & Pick<SaveJoinIndex, "untracked" | "factOnly">;
const confirmsFind = (state: SaveState | undefined) =>
  state === "completed" || state === "discovered" || state === "failed";

function trackingKeys(
  source: Pick<SaveSource, "snapshot" | "label" | "entries">,
  index: TrackingIndex,
) {
  const { snapshot, entries } = source;
  const untracked = new Set(index.untracked);
  const unread = unreadParts(source);
  if (snapshot !== undefined && snapshot.facts === undefined && !unread.has("facts"))
    for (const key of index.factOnly) untracked.add(key);
  const keys = { untracked: [...untracked].sort() };
  if (!needsContainerKeys(unread)) return keys;
  // Another part can prove a container was opened. Silence cannot rule it out.
  const unreadContainers = [...missingContainers(unread, index)]
    .filter((key) => !confirmsFind(entries[key]))
    .sort();
  return { ...keys, unreadContainers };
}

// A source stored before 2026-12-12, or made from a progress file, gets the build's untracked keys
// from the join index (the re-join step).
export const fillUntracked = (source: SaveSource, index: TrackingIndex): SaveSource => ({
  ...source,
  ...trackingKeys(source, index),
});
