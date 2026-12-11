import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  FloorId,
  Quest,
  StringId,
  QuestId,
  QuestLocation,
  StringsFile,
  WorldPosition,
} from "../../src/data/schema.ts";
import {
  entranceFor,
  focusOf,
  hiddenCount,
  mapMarkers,
  markersOf,
  matchesFilter,
  objectiveRows,
  orderJournal,
  questPoints,
  visibleObjectives,
  type JournalEntry,
} from "../../src/quests/model.ts";
import {
  Q1,
  Q2,
  contract,
  entrance,
  errand,
  index,
  interiors,
  q1,
  q2,
  strings,
  vaultFloor,
  withUnorderedErrand,
} from "./data.ts";

const summary = (markers: ReturnType<typeof markersOf>) =>
  markers.map(
    (marker) =>
      `${marker.source === "start" ? "start" : marker.source.slice(-1)}:${marker.kind}:${marker.position.x},${marker.position.y}`,
  );

test("until revealed, the objectives read in play order up to the third not done, whatever their stage", () => {
  const shown = (quest: Quest, done: ReadonlyArray<number> = []) =>
    visibleObjectives(quest, false, (id) => done.some((order) => id.endsWith(`${order + 1}`))).map(
      (objective) => objective.order,
    );
  expect(shown(errand!)).toEqual([0, 1, 2]);
  expect(hiddenCount(errand!, false)).toBe(3);
  // Two done: the next two not done join, and nothing after the third not done.
  expect(shown(errand!, [0, 2])).toEqual([0, 1, 2, 3, 4]);
  expect(hiddenCount(errand!, false, (id) => id.endsWith("1"))).toBe(2);
  // A late stage's first step and an early stage's last trade places.
  const played = {
    ...errand!,
    objectives: errand!.objectives.map((objective, order) => ({
      ...objective,
      playOrder: [5, 1, 0, 2, 3, 4][order]!,
    })),
  };
  expect(shown(played)).toEqual([2, 1, 3]);
  expect(visibleObjectives(errand!, true).map((objective) => objective.order)).toEqual([
    0, 1, 2, 3, 4, 5,
  ]);
  expect(hiddenCount(errand!, true)).toBe(0);
});

test("objectives flagged as unordered come last, whatever their play order, and their rows say so", () => {
  const flagged = withUnorderedErrand([0, 3]);
  const quest = flagged.quests.find(({ id }) => id === q1)!;
  expect(visibleObjectives(quest, true).map(({ order }) => order)).toEqual([1, 2, 4, 5, 0, 3]);
  expect(
    objectiveRows(quest, true, strings).map(({ text, orderUnknown }) => [text, orderUnknown]),
  ).toEqual([
    ["Search the old orchard.", false],
    ["Find the strongbox in the vault.", false],
    ["Talk to the courier.", false],
    ["Open the sealed door.", false],
    ["Read the notice at the crossing.", true],
    ["Wait until dusk.", true],
  ]);
  // Without a flag the ranks alone decide, as before.
  expect(objectiveRows(errand!, true, strings).some((row) => row.orderUnknown)).toBe(false);
});

test("each location variant gives the markers its stored positions allow", () => {
  const all = errand!.objectives.flatMap((objective) =>
    markersOf(q1, objective.id, objective.locations),
  );
  expect(
    all.map(({ kind, radius, conditional, floorId }) => ({ kind, radius, conditional, floorId })),
  ).toEqual([
    { kind: "point", radius: 0, conditional: false, floorId: undefined },
    { kind: "area", radius: 25, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: false, floorId: "vault-floor" },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: true, floorId: "vault-floor" },
  ]);
  expect(markersOf(q1, errand!.objectives[3]!.id, errand!.objectives[3]!.locations)).toEqual([]);
});

test("with no quest chosen the map holds only starts, of the types that are not hidden", () => {
  expect(summary(mapMarkers(index.quests, undefined, [], []))).toEqual([
    "start:point:60,-60",
    "start:point:80,-90",
  ]);
  expect(summary(mapMarkers(index.quests, undefined, [q1], []))).toEqual([
    "start:point:60,-60",
    "start:point:80,-90",
  ]);
  expect(summary(mapMarkers(index.quests, undefined, [], ["contract"]))).toEqual([
    "start:point:60,-60",
  ]);
});

test("a start is drawn with the pin its marker names, else its quest's expansion's", () => {
  const [start] = contract!.starts;
  const pins = (quests: typeof index.quests) =>
    mapMarkers(quests, undefined, [], []).map((marker) => [marker.quest, marker.pin]);
  expect(pins(index.quests)).toEqual([
    [Q1, "QuestAvailable"],
    [Q2, "QuestAvailableHoS"],
  ]);
  expect(pins([{ ...contract!, starts: [{ ...start!, pin: "QuestAvailableBaW" }] }])).toEqual([
    [Q2, "QuestAvailableBaW"],
  ]);
});

test("an area start carries its pin and follows the quest-type filter as a point start does", () => {
  const [start] = contract!.starts;
  if (start?.location._tag !== "Point") throw new Error("Expected a point start");
  const centre = Schema.decodeSync(WorldPosition)({ x: 141, y: -120, z: 4 });
  const { tag, evidence } = start.location;
  const location = Schema.decodeSync(QuestLocation)({
    _tag: "SearchArea",
    tag,
    centre,
    radius: 5,
    evidence,
  });
  const area = { ...contract!, starts: [{ ...start, location }] };
  expect(
    mapMarkers([area], undefined, [], []).map(({ kind, position, radius, pin }) => [
      kind,
      position,
      radius,
      pin,
    ]),
  ).toEqual([["area", centre, 5, "QuestAvailableHoS"]]);
  expect(mapMarkers([area], undefined, [], ["contract"])).toEqual([]);
});

test("a quest collapses identical starts and keeps distinct positions", () => {
  const start = errand!.starts[0]!;
  const { location } = start;
  if (location._tag !== "Point") throw new Error("Expected a point start");
  const otherPosition = Schema.decodeSync(WorldPosition)({ x: 60, y: -60, z: 6 });
  const starts = [
    start,
    { ...start, location: { ...location, position: { ...location.position } } },
    { ...start, location: { ...location, position: otherPosition } },
  ];
  const expected = [location.position, otherPosition];
  const locations = starts.map((start) => start.location);
  expect(markersOf(q1, "start", locations).map((marker) => marker.position)).toEqual(expected);
  expect(
    mapMarkers([{ ...errand!, starts }], undefined, [], []).map((marker) => marker.position),
  ).toEqual(expected);
});

test("a point and a search area at the same position both remain on the map", () => {
  const objective = errand!.objectives[0]!;
  const point = objective.locations[0]!;
  const area = errand!.objectives[1]!.locations[0]!;
  if (point._tag !== "Point" || area._tag !== "SearchArea") {
    throw new Error("Expected a point and a search area");
  }
  const markers = markersOf(q1, objective.id, [point, { ...area, centre: point.position }]);
  expect(markers.map(({ kind, radius, position }) => ({ kind, radius, position }))).toEqual([
    { kind: "point", radius: 0, position: point.position },
    { kind: "area", radius: area.radius, position: point.position },
  ]);
});

test("identical markers collapse and retain the full original marker", () => {
  const point = errand!.starts[0]!.location;
  if (point._tag !== "Point") throw new Error("Expected a point start");
  const original = { ...point, floorId: vaultFloor };
  const duplicate = { ...original, position: { ...original.position } };
  expect(markersOf(q1, "start", [original, duplicate])).toEqual([
    {
      quest: q1,
      source: "start",
      kind: "point",
      position: original.position,
      radius: 0,
      conditional: false,
      floorId: vaultFloor,
      featureId: original.featureId,
    },
  ]);
});

test("a chosen quest shows its start and its visible objectives, and later stages only once revealed", () => {
  expect(summary(mapMarkers(index.quests, q1, [], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
    "3:point:170,-170",
  ]);
  expect(summary(mapMarkers(index.quests, q1, [q2], [], (id) => id.endsWith("1")))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
    "3:point:170,-170",
  ]);
  expect(summary(mapMarkers(index.quests, q1, [q1], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
    "3:point:170,-170",
    "5:mobile:110,-100",
    "5:mobile:112,-102",
    "6:point:180,-160",
  ]);
  expect(summary(mapMarkers(index.quests, q2, [], ["contract"]))).toEqual([
    "start:point:80,-90",
    "1:area:130,-140",
  ]);
  expect(
    mapMarkers(
      index.quests,
      Schema.decodeSync(QuestId)("A0000000-00000000-00000000-000000FF"),
      [],
      [],
    ),
  ).toEqual([]);
});

test("an indoor objective leads to its entrance, an outdoor one to itself, and an unresolved one nowhere", () => {
  expect(entranceFor(interiors, vaultFloor)?.featureId).toBe(entrance);
  expect(entranceFor(interiors, Schema.decodeSync(FloorId)("other-floor"))).toBeUndefined();
  expect(focusOf(errand!.objectives[2]!, q1, interiors)).toEqual({
    x: 145,
    y: -170,
    sel: entrance,
  });
  expect(focusOf(errand!.objectives[2]!, q1, [])).toEqual({ x: 170, y: -170, sel: undefined });
  expect(focusOf(errand!.objectives[0]!, q1, interiors)).toEqual({
    x: 60,
    y: -60,
    sel: "fixture-land/NoticeBoard/fixture_quest_board",
  });
  expect(focusOf(errand!.objectives[1]!, q1, interiors)).toEqual({
    x: 120,
    y: -80,
    sel: undefined,
  });
  expect(focusOf(errand!.objectives[4]!, q1, interiors)).toEqual({
    x: 110,
    y: -100,
    sel: undefined,
  });
  expect(focusOf(errand!.objectives[3]!, q1, interiors)).toBeUndefined();
});

test("objectives a quest repeats with one text read as one line at the first one's place", () => {
  const repeated = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { ...strings.strings, "9000407": "Search the old orchard. " },
  });
  const rows = objectiveRows(errand!, true, repeated);
  expect(rows.map(({ text }) => text)).toEqual([
    "Read the notice at the crossing.",
    "Search the old orchard.",
    "Find the strongbox in the vault.",
    "Wait until dusk.",
    "Open the sealed door.",
  ]);
  const orchard = rows[1]!;
  expect(orchard.ids.map((id) => id.slice(-1))).toEqual(["2", "5"]);
  expect(orchard.locations.map(({ _tag }) => _tag)).toEqual(["SearchArea", "MobileTarget"]);
  expect(objectiveRows(errand!, false, repeated).map(({ ids }) => ids.length)).toEqual([1, 1, 1]);
});

const link = (before: string) => ({ quest: before, titleStringId: "1" });
const quest = (id: string, level: number | undefined, after: ReadonlyArray<string> = []) => {
  const [first, ...rest] = after;
  return Schema.decodeSync(Quest)({
    id,
    type: "main",
    titleStringId: "1",
    expansion: "base",
    journal: { bundle: "b", depotPath: "p" },
    starts: [],
    objectives: [],
    ...(level === undefined ? {} : { level }),
    ...(first === undefined ? {} : { after: [link(first), ...rest.map(link)] }),
  });
};
const entry = (title: string, level: number | undefined, after: ReadonlyArray<string> = []) => ({
  quest: quest(title, level, after),
  title,
});
const titles = (entries: ReadonlyArray<JournalEntry>) => entries.map(({ title }) => title);

test("main quests follow the story: a quest never comes before one it starts after", () => {
  const entries = [
    entry("Epilogue", 5, ["Finale"]),
    entry("Finale", 30, ["Opening"]),
    entry("Opening", 10),
    entry("Side story", 12),
    entry("Unlevelled", undefined),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Opening",
    "Side story",
    "Finale",
    "Epilogue",
    "Unlevelled",
  ]);
  expect(titles(orderJournal(entries, "title", "en"))).toEqual([
    "Epilogue",
    "Finale",
    "Opening",
    "Side story",
    "Unlevelled",
  ]);
});

test("a loop of predecessors still lists every quest, the lower level first", () => {
  const entries = [entry("B", 7, ["A"]), entry("A", 8, ["B"])];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual(["B", "A"]);
});

test("other quest types go by suggested level, then title, those without a level last", () => {
  const side = (title: string, level: number | undefined) => ({
    quest: { ...quest(title, level), type: "secondary" as const },
    title,
  });
  const entries = [side("Zed", 3), side("Alpha", undefined), side("Beta", 3), side("Gamma", 1)];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Gamma",
    "Beta",
    "Zed",
    "Alpha",
  ]);
});

test("the journal filter matches the start of each word, ignoring case and accents", () => {
  expect(matchesFilter("Family Matters", "fam mat")).toBe(true);
  expect(matchesFilter("Family Matters", "MATT")).toBe(true);
  expect(matchesFilter("Ciri's Story: The Race", "race ciri")).toBe(true);
  expect(matchesFilter("Family Matters", "atters")).toBe(false);
  expect(matchesFilter("Pyres of Novigrad", "  ")).toBe(true);
  expect(matchesFilter("Śluby", "slub")).toBe(true);
});

test("a quest's places are its shown objectives, indoor ones at their entrance, and areas whole", () => {
  expect(questPoints(errand!, false, interiors)).toEqual([
    [60, -60],
    [95, -105],
    [145, -55],
    [145, -170],
  ]);
  expect(questPoints(errand!, true, interiors)).toContainEqual([145, -170]);
  // With no objective marker the starts stand in.
  expect(questPoints({ ...errand!, objectives: [] }, false, interiors)).toEqual([[60, -60]]);
});

test("a quest without a level sorts at its nearest predecessor's level, and its chain keeps its place", () => {
  const entries = [
    entry("Epilogue", 30, ["Middle"]),
    entry("Middle", undefined, ["Opening"]),
    entry("Opening", 3),
    entry("Unlinked", undefined),
    entry("Late side story", 20),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Opening",
    "Middle",
    "Late side story",
    "Epilogue",
    "Unlinked",
  ]);
});

test("a quest without a level or a predecessor sorts at its nearest successor's level", () => {
  const entries = [
    entry("Epilogue", 30, ["Opening"]),
    entry("Opening", 3, ["First steps"]),
    entry("First steps", undefined, ["Prologue"]),
    entry("Prologue", undefined),
    entry("Side story", 2),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Side story",
    "Prologue",
    "First steps",
    "Opening",
    "Epilogue",
  ]);
});

test("of quests at one level, the one more quests start after comes first", () => {
  const entries = [
    entry("A flashback", 5),
    entry("The connection", 5),
    entry("Next one", 6, ["The connection"]),
    entry("Next two", 6, ["The connection"]),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "The connection",
    "A flashback",
    "Next one",
    "Next two",
  ]);
});

test("a level found through a successor passes on along the chain, and part 1 sorts at part 2's", () => {
  const typed = (title: string, level: number | undefined, after: ReadonlyArray<string> = []) => ({
    quest: { ...quest(title, level, after), type: "secondary" as const },
    title,
  });
  // Each part has its own title string; the shown title joins them.
  const part = (level: number | undefined, n: number) => ({
    quest: {
      ...quest(`Wine Wars ${n}`, level),
      type: "secondary" as const,
      titleStringId: Schema.decodeSync(StringId)(String(n + 1)),
      part: n,
    },
    title: "Wine Wars",
  });
  const entries = [
    typed("Wolf school", undefined),
    typed("Beast", 3, ["Wolf school"]),
    entry("Lilac", undefined, ["Wolf school"]),
    typed("Side story", 5),
    part(undefined, 1),
    part(40, 2),
    typed("Late side story", 39),
  ];
  expect(orderJournal(entries, "suggested", "en").map(({ quest }) => quest.id)).toEqual([
    "Wolf school",
    "Beast",
    "Lilac",
    "Side story",
    "Late side story",
    "Wine Wars 1",
    "Wine Wars 2",
  ]);
});

test("quests that name each other as predecessors are one unit, ready together at their lowest level", () => {
  const entries = [
    entry("Finale", 35, ["Opening"]),
    entry("Child of the loop", 31, ["Skjall", "Veni"]),
    entry("Veni", 28, ["Skjall"]),
    entry("Skjall", 28, ["Veni"]),
    entry("Opening", 10),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Opening",
    "Skjall",
    "Veni",
    "Child of the loop",
    "Finale",
  ]);
});

test("a quest without a level whose chain runs through other regions sorts at the extract's chain level", () => {
  // Its predecessor is in another region, so the region's list has no link to give it a level.
  const lilac = entry("Lilac", undefined, ["Prologue elsewhere"]);
  const entries = [
    entry("Something ends", 30),
    { ...lilac, quest: { ...lilac.quest, chainLevel: 3 } },
    entry("Incident", 2),
  ];
  expect(titles(orderJournal(entries, "suggested", "en"))).toEqual([
    "Incident",
    "Lilac",
    "Something ends",
  ]);
});
