import { Array as Arr } from "effect";
import { memoize } from "effect/Function";
import { firstBy } from "../data/by-id.ts";
import { textOf } from "../data/names.ts";
import type {
  Expansion,
  FeatureId,
  FloorId,
  ObjectiveId,
  Quest,
  QuestId,
  QuestLocation,
  QuestObjective,
  QuestStartPin,
  QuestType,
  StringId,
  StringsFile,
  WorldPosition,
} from "../data/schema.ts";
import { levelShown, type IndoorAt, type LevelBadge } from "../interiors/plans.ts";
import { fold, tokenize } from "../search/normalize.ts";
import { chainLevels } from "./chain-levels.ts";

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

// Objectives whose order the graph could not tell come after the ordered ones, however they rank.
const byPlay = (one: QuestObjective, other: QuestObjective): number =>
  Number(one.orderUnknown === true) - Number(other.orderUnknown === true) ||
  (one.playOrder ?? one.order) - (other.playOrder ?? other.order);

export const SHOWN_AHEAD = 3;
export type ObjectiveDone = (objective: ObjectiveId) => boolean;
const noneDone: ObjectiveDone = () => false;

// Until the later stages are revealed, the objectives read in play order up to the third not done,
// a repeat of a shown text included; the journal's stages hold early and late steps alike.
export function visibleObjectives(
  quest: Quest,
  revealed: boolean,
  done: ObjectiveDone = noneDone,
): ReadonlyArray<QuestObjective> {
  const played = quest.objectives.toSorted(byPlay);
  if (revealed) return played;
  const open = new Set<StringId>();
  return played.filter(({ id, textStringId }) => {
    if (open.size >= SHOWN_AHEAD) return open.has(textStringId);
    if (!done(id)) open.add(textStringId);
    return true;
  });
}

export function hiddenCount(
  quest: Quest,
  revealed: boolean,
  done: ObjectiveDone = noneDone,
): number {
  return quest.objectives.length - visibleObjectives(quest, revealed, done).length;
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
export const EXPANSION_PIN: Readonly<Record<Expansion, QuestStartPin>> = {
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
  done: ObjectiveDone = noneDone,
): ReadonlyArray<Marker> {
  if (selected === undefined) {
    return quests.flatMap((quest) => (hiddenTypes.includes(quest.type) ? [] : startMarkers(quest)));
  }
  const quest = questsById(quests).get(selected);
  if (quest === undefined) return [];
  return [
    ...startMarkers(quest),
    ...visibleObjectives(quest, revealed.includes(quest.id), done).flatMap((objective) =>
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

// Built once per interiors file; the first owner of a floor wins, as `find` would answer.
const ownersByFloor = memoize((interiors: ReadonlyArray<FloorOwner>) => {
  const owners = new Map<FloorId, FloorOwner>();
  for (const owner of interiors)
    for (const { id } of owner.floors) if (!owners.has(id)) owners.set(id, owner);
  return owners;
});
const questsById = memoize((quests: ReadonlyArray<Quest>) => firstBy(quests, ({ id }) => id));

export function entranceFor(
  interiors: ReadonlyArray<FloorOwner>,
  floorId: FloorId,
): FloorOwner["entrances"][number] | undefined {
  const interior = ownersByFloor(interiors).get(floorId);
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

// One journal line: objectives a quest repeats with the same text (Family Matters' three "Follow the
// lubberkin.") read as one, at the first one's place, and are marked done together.
export interface ObjectiveRow {
  readonly id: ObjectiveId;
  readonly ids: ReadonlyArray<ObjectiveId>;
  readonly text: string;
  readonly locations: ReadonlyArray<QuestLocation>;
  // The graph could not place it in play order; the journal lists it under its own heading.
  readonly orderUnknown: boolean;
}

export function objectiveRows(
  quest: Quest,
  revealed: boolean,
  strings: StringsFile | undefined,
  done: ObjectiveDone = noneDone,
): ReadonlyArray<ObjectiveRow> {
  const rows: Array<{
    id: ObjectiveId;
    ids: Array<ObjectiveId>;
    text: string;
    locations: Array<QuestLocation>;
    orderUnknown: boolean;
  }> = [];
  const byText = new Map<string, (typeof rows)[number]>();
  for (const objective of visibleObjectives(quest, revealed, done)) {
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
        orderUnknown: objective.orderUnknown === true,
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
  done: ObjectiveDone = noneDone,
): ReadonlyArray<readonly [number, number]> {
  const objectives = visibleObjectives(quest, revealed, done).flatMap((objective) =>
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
  const { levels, predecessors, successors } = linksOf(entries);
  const levelOf = ({ quest }: JournalEntry) => levels.get(quest.id) ?? Infinity;
  const leads = ({ quest }: JournalEntry) => successors.get(quest.id)?.length ?? 0;
  const byLevel = (left: JournalEntry, right: JournalEntry) =>
    levelOf(left) - levelOf(right) ||
    (left.quest.part ?? 0) - (right.quest.part ?? 0) ||
    leads(right) - leads(left) ||
    byTitle(left, right);
  if (order === "title") return entries.toSorted(byTitle);
  if (entries.some(({ quest }) => quest.type !== "main")) return entries.toSorted(byLevel);
  return storyOrder(entries, byLevel, predecessors);
}

// A quest's links among the listed ones: its `after`, and part N of a title follows part N - 1. A
// quest without a level sorts at the level its chain gives it (docs/ui.md §6.13, Journal order).
function linksOf(entries: ReadonlyArray<JournalEntry>): {
  readonly levels: ReadonlyMap<QuestId, number>;
  readonly predecessors: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>;
  readonly successors: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>;
} {
  const listed = new Set(entries.map(({ quest }) => quest.id));
  const parts = new Map(
    entries.flatMap(({ quest, title }) =>
      quest.part === undefined ? [] : [[`${title}/${quest.part}`, quest.id] as const],
    ),
  );
  const chain = entries.map(({ quest, title }) => {
    const part = quest.part === undefined ? undefined : parts.get(`${title}/${quest.part - 1}`);
    const after = [
      ...(quest.after ?? []).map(({ quest: id }) => id),
      ...(part === undefined ? [] : [part]),
    ].filter((id) => listed.has(id));
    return { id: quest.id, level: quest.level ?? quest.chainLevel, after };
  });
  const successors = new Map<QuestId, Array<QuestId>>();
  for (const { id, after } of chain) {
    for (const before of after) successors.set(before, [...(successors.get(before) ?? []), id]);
  }
  const predecessors = new Map(chain.map(({ id, after }) => [id, after]));
  return { levels: chainLevels(chain), predecessors, successors };
}

// Quests that name each other as predecessors, directly or round a loop, are one unit (Tarjan's
// strongly connected components).
function unitsOf(
  ids: ReadonlyArray<QuestId>,
  predecessors: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>,
): ReadonlyMap<QuestId, number> {
  const index = new Map<QuestId, number>();
  const low = new Map<QuestId, number>();
  const stack: Array<QuestId> = [];
  const units = new Map<QuestId, number>();
  const visit = (id: QuestId): void => {
    index.set(id, index.size);
    low.set(id, index.get(id)!);
    stack.push(id);
    for (const before of predecessors.get(id) ?? []) {
      if (!index.has(before)) {
        visit(before);
        low.set(id, Math.min(low.get(id)!, low.get(before)!));
      } else if (!units.has(before) && stack.includes(before)) {
        low.set(id, Math.min(low.get(id)!, index.get(before)!));
      }
    }
    if (low.get(id) !== index.get(id)) return;
    const unit = units.size;
    for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
      units.set(member, unit);
      if (member === id) break;
    }
  };
  for (const id of ids) if (!index.has(id)) visit(id);
  return units;
}

// The lowest-level unit whose listed predecessors outside it are all placed comes next, its members
// by level, so a chain keeps the order of `after` and quests the graph does not link fall in by
// level; of one level, the quest that more quests start after goes first.
function storyOrder<E extends JournalEntry>(
  entries: ReadonlyArray<E>,
  byLevel: (left: JournalEntry, right: JournalEntry) => number,
  predecessors: ReadonlyMap<QuestId, ReadonlyArray<QuestId>>,
): ReadonlyArray<E> {
  const units = unitsOf(
    entries.map(({ quest }) => quest.id),
    predecessors,
  );
  const unitOf = ({ quest }: JournalEntry) => units.get(quest.id);
  const placed = new Set<QuestId>();
  const left = entries.toSorted(byLevel);
  const ordered: Array<E> = [];
  while (left.length > 0) {
    const ready = left.find((entry) =>
      left
        .filter((other) => unitOf(other) === unitOf(entry))
        .every(({ quest }) =>
          (predecessors.get(quest.id) ?? []).every(
            (before) => placed.has(before) || units.get(before) === unitOf(entry),
          ),
        ),
    );
    if (ready === undefined) break;
    for (const member of left.filter((other) => unitOf(other) === unitOf(ready))) {
      left.splice(left.indexOf(member), 1);
      placed.add(member.quest.id);
      ordered.push(member);
    }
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
