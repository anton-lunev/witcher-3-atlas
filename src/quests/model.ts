import { Array as Arr } from "effect";
import { textOf } from "../data/names.ts";
import type {
  Expansion,
  FeatureId,
  FloorId,
  ObjectiveId,
  Quest,
  QuestId,
  QuestIndex,
  QuestLocation,
  QuestObjective,
  QuestStartPin,
  QuestType,
  StringId,
  StringsFile,
  WorldPosition,
} from "../data/schema.ts";
import { levelShown, type IndoorAt, type LevelBadge } from "../interiors/plans.ts";
import type { SearchEntry } from "../search/index.ts";
import { fold, tokenize } from "../search/normalize.ts";

export interface Marker {
  readonly quest: QuestId;
  readonly source: ObjectiveId | "start";
  readonly kind: "point" | "area" | "mobile";
  readonly position: WorldPosition;
  readonly radius: number;
  readonly conditional: boolean;
  readonly floorId: FloorId | undefined;
  readonly featureId: FeatureId | undefined;
  readonly found?: boolean;
  // The floor, when it is not the one drawn at the marker's spot.
  readonly level?: LevelBadge;
  // A start's map pin, and its quest's type for the type mark.
  readonly pin?: QuestStartPin;
  readonly questType?: QuestType;
}

export interface FloorOwner {
  readonly entrances: ReadonlyArray<{
    readonly featureId: FeatureId;
    readonly floorId: FloorId;
    readonly position: WorldPosition;
  }>;
  readonly floors: ReadonlyArray<{ readonly id: FloorId }>;
}

export interface Focus {
  readonly x: number;
  readonly y: number;
  readonly sel: FeatureId | undefined;
}

const byPlay = (one: QuestObjective, other: QuestObjective): number =>
  (one.playOrder ?? one.order) - (other.playOrder ?? other.order);

// The journal's phases decide what is hidden; the shown objectives read in play order.
export function visibleObjectives(quest: Quest, revealed: boolean): ReadonlyArray<QuestObjective> {
  if (revealed) return quest.objectives.toSorted(byPlay);
  const firstStage = quest.objectives.reduce(
    (lowest, objective) => Math.min(lowest, objective.stage),
    Infinity,
  );
  return quest.objectives.filter((objective) => objective.stage === firstStage).toSorted(byPlay);
}

export function hiddenCount(quest: Quest, revealed: boolean): number {
  return quest.objectives.length - visibleObjectives(quest, revealed).length;
}

// The journal's first entry opens the quest; the later ones tell how it goes.
export function visibleDescriptions(quest: Quest, revealed: boolean): ReadonlyArray<StringId> {
  const all = quest.descriptionStringIds ?? [];
  return revealed ? all : all.slice(0, 1);
}

function sameMarker(left: Marker, right: Marker): boolean {
  return (
    left.quest === right.quest &&
    left.source === right.source &&
    left.kind === right.kind &&
    samePosition(left.position, right.position) &&
    left.radius === right.radius &&
    left.conditional === right.conditional &&
    left.floorId === right.floorId &&
    left.featureId === right.featureId &&
    left.pin === right.pin
  );
}

function samePosition(left: WorldPosition, right: WorldPosition): boolean {
  return left.x === right.x && left.y === right.y && left.z === right.z;
}

export function markersOf(
  quest: QuestId,
  source: ObjectiveId | "start",
  locations: ReadonlyArray<QuestLocation>,
): ReadonlyArray<Marker> {
  const base = {
    quest,
    source,
    radius: 0,
    conditional: false,
    floorId: undefined,
    featureId: undefined,
  };
  const markers = locations.flatMap((location): ReadonlyArray<Marker> => {
    switch (location._tag) {
      case "Point":
        return [
          {
            ...base,
            kind: "point",
            position: location.position,
            floorId: location.floorId,
            featureId: location.featureId,
          },
        ];
      case "SearchArea":
        return [
          {
            ...base,
            kind: "area",
            position: location.centre,
            radius: location.radius,
            floorId: location.floorId,
          },
        ];
      case "MobileTarget":
        return location.knownPositions.map((position) => ({ ...base, kind: "mobile", position }));
      case "Unresolved":
        return [];
      case "ConditionalTarget":
        return markersOf(quest, source, [location.target]).map((marker) => ({
          ...marker,
          conditional: true,
        }));
    }
  });
  return Arr.dedupeWith(markers, sameMarker);
}

// The quest-available pin of each expansion, for a start whose marker names none.
const EXPANSION_PIN: Readonly<Record<Expansion, QuestStartPin>> = {
  base: "QuestAvailable",
  "hearts-of-stone": "QuestAvailableHoS",
  "blood-and-wine": "QuestAvailableBaW",
};

export function startMarkers(quest: Quest): ReadonlyArray<Marker> {
  const markers = quest.starts.flatMap((start) =>
    markersOf(quest.id, "start", [start.location]).map((marker) => ({
      ...marker,
      pin: start.pin ?? EXPANSION_PIN[quest.expansion],
      questType: quest.type,
    })),
  );
  return Arr.dedupeWith(markers, sameMarker);
}

export function mapMarkers(
  quests: ReadonlyArray<Quest>,
  selected: QuestId | undefined,
  revealed: ReadonlyArray<QuestId>,
  hiddenTypes: ReadonlyArray<QuestType>,
): ReadonlyArray<Marker> {
  if (selected === undefined) {
    return quests.flatMap((quest) => (hiddenTypes.includes(quest.type) ? [] : startMarkers(quest)));
  }
  const quest = quests.find((quest) => quest.id === selected);
  if (quest === undefined) return [];
  return [
    ...startMarkers(quest),
    ...visibleObjectives(quest, revealed.includes(quest.id)).flatMap((objective) =>
      markersOf(quest.id, objective.id, objective.locations),
    ),
  ];
}

// docs/ui.md, 6.17: a marker obeys the level filter as a pin does, but the chosen quest's own stay,
// with their floor's badge.
export function markersOnLevels(
  markers: ReadonlyArray<Marker>,
  levelOf: (floor: FloorId) => IndoorAt | undefined,
  shown: ReadonlyMap<string, number>,
  quest: QuestId | undefined,
): ReadonlyArray<Marker> {
  return markers.flatMap((marker) => {
    const at = marker.floorId === undefined ? undefined : levelOf(marker.floorId);
    const { hidden, badge } = levelShown(at, shown);
    if (hidden && marker.quest !== quest) return [];
    return [badge === undefined ? marker : { ...marker, level: badge }];
  });
}

export function entranceFor(
  interiors: ReadonlyArray<FloorOwner>,
  floorId: FloorId,
): FloorOwner["entrances"][number] | undefined {
  const interior = interiors.find(({ floors }) => floors.some(({ id }) => id === floorId));
  return (
    interior?.entrances.find((entrance) => entrance.floorId === floorId) ?? interior?.entrances[0]
  );
}

export function focusOf(
  objective: Pick<QuestObjective, "id" | "locations">,
  quest: QuestId,
  interiors: ReadonlyArray<FloorOwner>,
): Focus | undefined {
  const [marker] = markersOf(quest, objective.id, objective.locations);
  if (marker === undefined) return undefined;
  const entrance =
    marker.floorId === undefined ? undefined : entranceFor(interiors, marker.floorId);
  const { x, y } = entrance?.position ?? marker.position;
  return { x, y, sel: entrance?.featureId ?? marker.featureId };
}

export function questEntries(
  index: QuestIndex,
  strings: StringsFile | undefined,
): ReadonlyArray<SearchEntry> {
  return index.quests.flatMap((quest): ReadonlyArray<SearchEntry> => {
    const text = textOf(strings, quest.titleStringId);
    return text === undefined ? [] : [{ id: quest.id, text, kind: "quest" }];
  });
}

// One journal line: objectives a quest repeats with the same text (Family Matters' three "Follow the
// lubberkin.") read as one, at the first one's place, and are marked done together.
export interface ObjectiveRow {
  readonly id: ObjectiveId;
  readonly ids: ReadonlyArray<ObjectiveId>;
  readonly text: string;
  readonly locations: ReadonlyArray<QuestLocation>;
}

export function objectiveRows(
  quest: Quest,
  revealed: boolean,
  strings: StringsFile | undefined,
): ReadonlyArray<ObjectiveRow> {
  const rows: Array<{
    id: ObjectiveId;
    ids: Array<ObjectiveId>;
    text: string;
    locations: Array<QuestLocation>;
  }> = [];
  const byText = new Map<string, (typeof rows)[number]>();
  for (const objective of visibleObjectives(quest, revealed)) {
    const raw = textOf(strings, objective.textStringId);
    if (raw === undefined) continue;
    const text = raw.trim();
    const row = byText.get(text);
    if (row === undefined) {
      const added = {
        id: objective.id,
        ids: [objective.id],
        text,
        locations: [...objective.locations],
      };
      rows.push(added);
      byText.set(text, added);
    } else {
      row.ids.push(objective.id);
      row.locations.push(...objective.locations);
    }
  }
  return rows;
}

// Where a quest's shown objectives are on the outdoor map: an indoor one at its entrance.
export function questPoints(
  quest: Quest,
  revealed: boolean,
  interiors: ReadonlyArray<FloorOwner>,
): ReadonlyArray<readonly [number, number]> {
  const objectives = visibleObjectives(quest, revealed).flatMap((objective) =>
    markersOf(quest.id, objective.id, objective.locations),
  );
  const markers = objectives.length > 0 ? objectives : startMarkers(quest);
  return markers.flatMap((marker): ReadonlyArray<readonly [number, number]> => {
    const entrance =
      marker.floorId === undefined ? undefined : entranceFor(interiors, marker.floorId);
    if (entrance !== undefined) return [[entrance.position.x, entrance.position.y]];
    const { x, y } = marker.position;
    return marker.kind === "area"
      ? [
          [x - marker.radius, y - marker.radius],
          [x + marker.radius, y + marker.radius],
        ]
      : [[x, y]];
  });
}

// docs/ui.md §6.13, Journal order. "suggested": main quests in story order, the others by
// suggested level; "title": A to Z.
export type JournalOrder = "suggested" | "title";

export interface JournalEntry {
  readonly quest: Quest;
  readonly title: string;
}

export function orderJournal<E extends JournalEntry>(
  entries: ReadonlyArray<E>,
  order: JournalOrder,
  language: string | undefined,
): ReadonlyArray<E> {
  const collator = new Intl.Collator(language);
  const byTitle = (left: JournalEntry, right: JournalEntry) =>
    collator.compare(left.title, right.title);
  const { levels, successors } = linksOf(entries);
  const levelOf = ({ quest }: JournalEntry) => levels.get(quest.id) ?? Infinity;
  const leads = ({ quest }: JournalEntry) => successors.get(quest.id)?.length ?? 0;
  const byLevel = (left: JournalEntry, right: JournalEntry) =>
    levelOf(left) - levelOf(right) ||
    (left.quest.part ?? 0) - (right.quest.part ?? 0) ||
    leads(right) - leads(left) ||
    byTitle(left, right);
  if (order === "title") return entries.toSorted(byTitle);
  if (entries.some(({ quest }) => quest.type !== "main")) return entries.toSorted(byLevel);
  return storyOrder(entries, byLevel);
}

// A quest without a level sorts at its nearest listed predecessor's, else its nearest listed
// successor's, so a chain through it keeps its place (docs/ui.md §6.13, Journal order). Part N of a
// title follows part N - 1, and a level found this way passes on until none changes.
function linksOf(entries: ReadonlyArray<JournalEntry>): {
  readonly levels: ReadonlyMap<QuestId, number>;
  readonly successors: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>;
} {
  const quests = new Map(entries.map(({ quest }) => [quest.id, quest]));
  const predecessors = new Map<QuestId, ReadonlyArray<QuestId>>();
  const successors = new Map<QuestId, Array<QuestId>>();
  const parts = new Map(
    entries.flatMap(({ quest, title }) =>
      quest.part === undefined ? [] : [[`${title}/${quest.part}`, quest.id] as const],
    ),
  );
  for (const { quest, title } of entries) {
    const part = quest.part === undefined ? undefined : parts.get(`${title}/${quest.part - 1}`);
    const before = [
      ...(quest.after ?? []).map(({ quest: id }) => id),
      ...(part === undefined ? [] : [part]),
    ].filter((id) => quests.has(id));
    predecessors.set(quest.id, before);
    for (const id of before) successors.set(id, [...(successors.get(id) ?? []), quest.id]);
  }
  const nearest = (
    known: ReadonlyMap<QuestId, number>,
    start: QuestId,
    linked: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>,
    pick: (...levels: ReadonlyArray<number>) => number,
  ): number | undefined => {
    const seen = new Set([start]);
    for (let frontier = [start]; frontier.length > 0;) {
      const next = frontier.flatMap((id) => linked.get(id) ?? []).filter((id) => !seen.has(id));
      for (const id of next) seen.add(id);
      const found = next.flatMap((id) => known.get(id) ?? []);
      if (found.length > 0) return pick(...found);
      frontier = next;
    }
    return undefined;
  };
  let levels = new Map(
    entries.flatMap(({ quest }) =>
      quest.level === undefined ? [] : [[quest.id, quest.level] as const],
    ),
  );
  for (let size = -1; size < levels.size;) {
    size = levels.size;
    const known = levels;
    const found = entries.flatMap(({ quest }) => {
      if (known.has(quest.id)) return [];
      const level =
        nearest(known, quest.id, predecessors, Math.max) ??
        nearest(known, quest.id, successors, Math.min);
      return level === undefined ? [] : [[quest.id, level] as const];
    });
    levels = new Map([...known, ...found]);
  }
  return { levels, successors };
}

// The lowest-level quest whose listed predecessors are all placed comes next, so a chain keeps the
// order of `after` and quests the graph does not link fall in by level; of one level, the quest
// that more quests start after goes first.
function storyOrder<E extends JournalEntry>(
  entries: ReadonlyArray<E>,
  byLevel: (left: JournalEntry, right: JournalEntry) => number,
): ReadonlyArray<E> {
  const listed = new Set(entries.map(({ quest }) => quest.id));
  const placed = new Set<QuestId>();
  const left = entries.toSorted(byLevel);
  const ordered: Array<E> = [];
  while (left.length > 0) {
    const ready = left.findIndex(({ quest }) =>
      (quest.after ?? []).every(({ quest: before }) => !listed.has(before) || placed.has(before)),
    );
    // A loop of predecessors would leave none ready; the lowest level then goes first.
    const [next] = left.splice(Math.max(ready, 0), 1);
    if (next === undefined) break;
    placed.add(next.quest.id);
    ordered.push(next);
  }
  return ordered;
}

// The journal filter: every word must start a word of the title, as the search folds them.
export function matchesFilter(title: string, filter: string): boolean {
  const words = tokenize(fold(filter));
  if (words.length === 0) return true;
  const titleWords = tokenize(fold(title));
  return words.every((word) => titleWords.some((each) => each.startsWith(word)));
}
