import { Schema } from "effect";
import { expect, test } from "vitest";
import { cardTitle, namedPlaces, nearestPlace } from "../../src/data/card-title.ts";
import {
  categoryName,
  featureDescription,
  featureLabel,
  pinTypeName,
  plainGameText,
  questLevelText,
  questsStartedAt,
  regionName,
  textOf,
} from "../../src/data/names.ts";
import {
  AtlasEntry,
  FeatureId,
  LegendFile,
  QuestIndex,
  StringId,
  StringsFile,
  WorldPoint,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { feature } from "../builders.ts";
import { Q1, index } from "../quests/data.ts";

const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "1053361": "Novigrad", "1079778": "Velen - No Man's Land" },
});
const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    { id: "velen-novigrad", manifest: "m.json", nameStringIds: ["1053361", "1079778"] },
    { id: "spiral", manifest: "s.json", nameStringIds: ["42"] },
    { id: "nameless", manifest: "n.json", nameStringIds: [] },
  ],
  locales: [],
  coverage: "c.json",
  legend: "l.json",
});
const [velen, spiral, nameless] = entry.regions;

test("a region shows every name it has, and its ID when it has none", () => {
  expect(regionName(velen!, strings)).toBe("Novigrad · Velen - No Man's Land");
  expect(regionName(spiral!, strings)).toBe("spiral");
  expect(regionName(nameless!, strings)).toBe("nameless");
  expect(regionName(velen!, undefined)).toBe("velen-novigrad");
});

test("a text is looked up by its ID", () => {
  expect(textOf(strings, velen!.nameStringIds[0])).toBe("Novigrad");
  expect(textOf(strings, spiral!.nameStringIds[0])).toBeUndefined();
  expect(textOf(strings, undefined)).toBeUndefined();
  expect(textOf(undefined, velen!.nameStringIds[0])).toBeUndefined();
});

const legend = Schema.decodeSync(LegendFile)({
  pinTypes: [
    { pinType: "RoadSign", nameStringId: "9000201" },
    { pinType: "Whetstone" },
    { pinType: "Entrance", nameStringId: "77" },
  ],
  categories: [
    { id: "general", nameStringId: "9000210" },
    { id: "exploration", nameStringId: "78" },
    { id: "other" },
  ],
});
const legendStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "9000001": "Fixture Crossing", "9000201": "Signpost", "9000210": "General" },
});
const pin = (pinType: string, tag: string, nameStringId?: string) =>
  feature(tag, pinType, 0, 0, nameStringId === undefined ? {} : { nameStringId });

test("a feature is labelled with its own name, else its type's name, else its type spelled out", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), legendStrings, legend)).toBe(
    "Fixture Crossing",
  );
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("RoadSign", "lost_name", "55"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("Whetstone", "Whetstone"), legendStrings, legend)).toBe("Whetstone");
  // A type the game has no name for is spelled out as the legend row spells it, never the raw tag.
  expect(featureLabel(pin("Entrance", "cave_door"), legendStrings, legend)).toBe("Entrance");
  expect(featureLabel(pin("Teleport", "q104_teleport4"), legendStrings, legend)).toBe("Teleport");
  expect(
    featureLabel(pin("RoadSign", "x", undefined), legendStrings, { ...legend, pinTypes: [] }),
  ).toBe("Road Sign");
});

test("while the strings or the legend are loading the label is the tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), undefined, legend)).toBe(
    "fixture_crossing",
  );
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, undefined)).toBe(
    "unnamed_sign",
  );
});

test("pin types and categories have the game's name when the legend and the strings hold it", () => {
  expect([
    pinTypeName("RoadSign", legendStrings, legend),
    pinTypeName("Whetstone", legendStrings, legend),
    pinTypeName("Entrance", legendStrings, legend),
  ]).toEqual(["Signpost", undefined, undefined]);
  expect([
    categoryName("general", legendStrings, legend),
    categoryName("exploration", legendStrings, legend),
    categoryName("other", legendStrings, legend),
    categoryName("buffs", legendStrings, legend),
  ]).toEqual(["General", undefined, undefined, undefined]);
  expect([
    pinTypeName("RoadSign", undefined, legend),
    categoryName("general", legendStrings, undefined),
  ]).toEqual([undefined, undefined]);
});

test("a hollow tree, which the game never names, takes the atlas's name", async () => {
  await i18nReady;
  expect(pinTypeName("HollowTree", legendStrings, legend)).toBe(en.pin.hollowTree);
  expect(featureLabel(pin("HollowTree", "C0000000"), undefined, undefined)).toBe(en.pin.hollowTree);
});

test("a description is the pin's own text, else its type's", () => {
  const described = Schema.decodeSync(LegendFile)({
    pinTypes: [{ pinType: "RoadSign", descriptionStringId: "9000203" }],
    categories: [],
  });
  const texts = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "9000202": "Own text", "9000203": "Type text" },
  });
  const own = {
    ...pin("RoadSign", "a"),
    descriptionStringId: Schema.decodeSync(StringId)("9000202"),
  };
  const lost = { ...own, descriptionStringId: Schema.decodeSync(StringId)("1") };
  expect(featureDescription(own, texts, described)).toBe("Own text");
  expect(featureDescription(lost, texts, described)).toBe("Type text");
  expect(featureDescription(pin("Whetstone", "b"), texts, described)).toBeUndefined();
  expect(featureDescription(own, undefined, described)).toBeUndefined();
});

test("a pin's own text that is only a place and its type's name gives way to the type's text", () => {
  const board = Schema.decodeSync(LegendFile)({
    pinTypes: [{ pinType: "NoticeBoard", nameStringId: "9000204", descriptionStringId: "9000203" }],
    categories: [],
  });
  const texts = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: {
      "9000202": "Midcopse notice board.",
      "9000203": "Type text",
      "9000204": "Notice Board",
      "9000205": "Peasants post their requests here. The notice board is old.",
    },
  });
  const withText = (id: string) => ({
    ...pin("NoticeBoard", "a"),
    descriptionStringId: Schema.decodeSync(StringId)(id),
  });
  expect(featureDescription(withText("9000202"), texts, board)).toBe("Type text");
  // A real paragraph that ends in the type's name stays.
  expect(featureDescription(withText("9000205"), texts, board)).toBe(
    "Peasants post their requests here. The notice board is old.",
  );
});

test("a card is titled by its kind or its own name and the nearest named place", async () => {
  await i18nReady;
  const shared = [Schema.decodeSync(StringId)("9000300")];
  const base = { label: "x", nameStringId: undefined, shared, place: undefined };
  const sign = feature("s", "RoadSign", 0, 0, { nameStringId: "9000001" });
  const far = feature("f", "RoadSign", 700, 0, { nameStringId: "9000201" });
  const point = (x: number, y: number) => Schema.decodeSync(WorldPoint)({ x, y });
  const places = namedPlaces([sign, far], legendStrings, legend);
  expect(nearestPlace(places, point(100, 100))).toBe("Fixture Crossing");
  expect(nearestPlace(places, point(0, 650))).toBeUndefined();
  expect(nearestPlace(places, undefined)).toBeUndefined();
  // A settlement named by its notice board wins over a nearer gate's signpost.
  const town = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1": "Oxenfurt Gate", "2": "Mulbrydale notice board", "3": "Notice Board" },
  });
  const boards = { ...legend, pinTypes: [{ pinType: "NoticeBoard", nameStringId: "3" }] };
  const gate = feature("g", "RoadSign", 0, 0, { nameStringId: "1" });
  const board = feature("b", "NoticeBoard", 200, 0, { nameStringId: "2" });
  const townPlaces = namedPlaces([gate, board], town, Schema.decodeSync(LegendFile)(boards));
  expect(nearestPlace(townPlaces, point(10, 0))).toBe("Mulbrydale");
  expect(nearestPlace(townPlaces, point(-300, 0))).toBe("Oxenfurt Gate");
  const at = "Fixture Crossing";
  expect(
    cardTitle({ ...base, label: at, pinType: "RoadSign", kind: "Signpost", name: at, place: at }),
  ).toBe(at);
  expect(
    cardTitle({ ...base, pinType: "Shopkeeper", kind: "Merchant", name: "Zoltan", place: at }),
  ).toBe("Zoltan, Fixture Crossing");
  // A name several characters carry, as "Merchant", gives way to the kind.
  expect(
    cardTitle({
      ...base,
      pinType: "GwentPlayer",
      kind: "Gwent player",
      name: "Merchant",
      nameStringId: shared[0],
      place: at,
    }),
  ).toBe("Gwent player, Fixture Crossing");
  expect(cardTitle({ ...base, pinType: "Shopkeeper", kind: "Merchant", name: undefined })).toBe(
    "Merchant",
  );
  expect(
    cardTitle({ ...base, pinType: "NoticeBoard", kind: "Notice board", name: "Lindenvale" }),
  ).toBe("Notice board, Lindenvale");
  expect(
    cardTitle({
      ...base,
      pinType: "NoticeBoard",
      kind: "Notice board",
      name: "Midcopse notice board",
    }),
  ).toBe("Notice board, Midcopse");
  expect(
    cardTitle({
      ...base,
      label: "Chest",
      pinType: undefined,
      kind: undefined,
      name: undefined,
      place: at,
    }),
  ).toBe("Chest, Fixture Crossing");
});

test("game markup becomes plain text: a break is a new line and other tags are dropped", () => {
  expect(plainGameText("One<br>two<BR/><font color='#fff'>three</font> <i>four</i>")).toBe(
    "One\ntwo\nthree four",
  );
});

test("the quests that start at a pin, including behind a condition, and their level text", () => {
  const quests = Schema.decodeSync(QuestIndex)({
    ...Schema.encodeSync(QuestIndex)(index),
    levelLabelStringId: "9000420",
  });
  const board = Schema.decodeSync(FeatureId)("fixture-land/NoticeBoard/fixture_quest_board");
  const found = questsStartedAt(quests.quests, board);
  expect(found.map(({ id }) => id)).toEqual([Q1]);
  const texts = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "9000420": "Suggested level" },
  });
  const levelled = { ...found[0]!, level: 1200 };
  expect(questLevelText(levelled, quests, texts, "en")).toBe("Suggested level 1,200");
  expect(questLevelText(found[0]!, quests, texts, "en")).toBeUndefined();
  expect(questLevelText(levelled, index, texts, "en")).toBeUndefined();
  const hidden = {
    ...found[0]!,
    starts: found[0]!.starts.map((start) => ({
      ...start,
      location: {
        _tag: "ConditionalTarget" as const,
        condition: "disabled-at-start" as const,
        target: start.location as Extract<typeof start.location, { _tag: "Point" }>,
      },
    })),
  };
  expect(questsStartedAt([hidden], board)).toHaveLength(1);
});
