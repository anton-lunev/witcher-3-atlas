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
  // A start's map pin.
  readonly pin?: QuestStartPin;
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

export function visibleObjectives(quest: Quest, revealed: boolean): ReadonlyArray<QuestObjective> {
  if (revealed) return quest.objectives;
  const firstStage = quest.objectives.reduce(
    (lowest, objective) => Math.min(lowest, objective.stage),
    Infinity,
  );
  return quest.objectives.filter((objective) => objective.stage === firstStage);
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
  objective: QuestObjective,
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
