import { Schema } from "effect";
import { expect, test } from "vitest";
import { cardTitle, namedPlaces, nearestPlace } from "../../src/data/card-title.ts";
import {
  categoryName,
  featureDescription,
  featureLabel,
  itemName,
  namedItemText,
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

test("a feature uses its own name, its game's type name, or the localized atlas fallback", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), legendStrings, legend)).toBe(
    "Fixture Crossing",
  );
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("RoadSign", "lost_name", "55"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("Whetstone", "Whetstone"), legendStrings, legend)).toBe(en.pin.whetstone);
  expect(featureLabel(pin("Entrance", "cave_door"), legendStrings, legend)).toBe(en.pin.entrance);
  expect(featureLabel(pin("Teleport", "q104_teleport4"), legendStrings, legend)).toBe(
    en.pin.teleport,
  );
  expect(
    featureLabel(pin("RoadSign", "x", undefined), legendStrings, { ...legend, pinTypes: [] }),
  ).toBe(en.pin.roadSign);
  expect(featureLabel(pin("Zeppelin", "fixture_airship"), legendStrings, legend)).toBe(
    en.pin.unknownType,
  );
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

test("a file's pin types are indexed once, not scanned for every feature", () => {
  let scans = 0;
  const file = Schema.decodeSync(LegendFile)({
    pinTypes: [
      { pinType: "RoadSign", nameStringId: "9000201" },
      { pinType: "RoadSign", nameStringId: "1" },
    ],
    categories: [],
  });
  const counted = {
    ...file,
    pinTypes: Object.assign([...file.pinTypes], {
      find: () => {
        scans += 1;
        return undefined;
      },
    }),
  };
  for (let at = 0; at < 50; at += 1) {
    expect(pinTypeName("RoadSign", legendStrings, counted)).toBe("Signpost");
    expect(featureDescription(pin("RoadSign", "a"), legendStrings, counted)).toBeUndefined();
  }
  expect(scans).toBe(0);
  expect(pinTypeName("Missing", legendStrings, counted)).toBeUndefined();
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

// Boards and signposts as the game places them, in metres; the far pair sets the region's
// spacing of named places (docs/ui.md §6.8).
const townStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "1": "Oxenfurt Gate",
    "2": "Mulbrydale notice board",
    "3": "Notice Board",
    "4": "Far Mill",
    "5": "Far Ford",
    "6": "Claywich",
    "7": "Alpha",
    "8": "Beta",
  },
});
const boardLegend = Schema.decodeSync(LegendFile)({
  ...legend,
  pinTypes: [{ pinType: "NoticeBoard", nameStringId: "3" }],
});
const at = (x: number, y: number) => Schema.decodeSync(WorldPoint)({ x, y });
const farPair = [
  feature("m", "RoadSign", 3000, 0, { nameStringId: "4" }),
  feature("f", "RoadSign", 3000, 400, { nameStringId: "5" }),
];

test("a pin inside a town's gate takes the town its board names; at or beyond the gate, the gate", () => {
  const places = namedPlaces(
    [
      feature("b", "NoticeBoard", 0, 0, { nameStringId: "2" }),
      feature("g", "RoadSign", 150, 0, { nameStringId: "1" }),
      ...farPair,
    ],
    townStrings,
    boardLegend,
  );
  expect(nearestPlace(places, at(110, 0))).toBe("Mulbrydale");
  expect(nearestPlace(places, at(190, 0))).toBe("Oxenfurt Gate");
  expect(nearestPlace(places, at(148, 3))).toBe("Oxenfurt Gate");
  expect(nearestPlace(places, at(20, 0))).toBe("Mulbrydale");
});

test("a signpost farther from its board than named places usually are apart is a place of its own", () => {
  const places = namedPlaces(
    [
      feature("b", "NoticeBoard", 0, 0, { nameStringId: "2" }),
      feature("c", "RoadSign", 500, 0, { nameStringId: "6" }),
      ...farPair,
    ],
    townStrings,
    boardLegend,
  );
  expect(nearestPlace(places, at(400, 0))).toBe("Claywich");
});

test("a pin by a gate of one town never takes a nearer-looking board of another", () => {
  const places = namedPlaces(
    [
      feature("a", "NoticeBoard", 0, 0, { nameStringId: "7" }),
      feature("b", "NoticeBoard", 300, 0, { nameStringId: "8" }),
      feature("g", "RoadSign", 100, 0, { nameStringId: "1" }),
      ...farPair,
    ],
    townStrings,
    boardLegend,
  );
  expect(nearestPlace(places, at(140, 30))).toBe("Oxenfurt Gate");
  expect(nearestPlace(places, at(60, 0))).toBe("Alpha");
});

test("places read before the legend loads never keep a board's full name", () => {
  const features = [feature("b", "NoticeBoard", 0, 0, { nameStringId: "2" }), ...farPair];
  expect(nearestPlace(namedPlaces(features, townStrings, undefined), at(5, 0))).not.toBe(
    "Mulbrydale",
  );
  expect(nearestPlace(namedPlaces(features, townStrings, boardLegend), at(5, 0))).toBe(
    "Mulbrydale",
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

const itemStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "1": "Trousers diagram - untranslated",
    "2": "Allspice root",
    "3": "Chest Armor",
    "4": "Wine - dry",
    "5": "Boots",
  },
});
const id = Schema.decodeSync(StringId);

test("an item's name loses the game's ' - untranslated' suffix and nothing else", async () => {
  await i18nReady;
  expect(itemName(itemStrings, { nameStringId: id("1") })).toBe("Trousers diagram");
  expect(itemName(itemStrings, { nameStringId: id("2") })).toBe("Allspice root");
  expect(itemName(itemStrings, { nameStringId: id("4") })).toBe("Wine - dry");
  expect(namedItemText(itemStrings, id("1"))).toBe("Trousers diagram");
  expect(namedItemText(itemStrings, undefined)).toBeUndefined();
});

test("an item without a name takes the game's word for its kind, else 'Item', never its ID", async () => {
  await i18nReady;
  expect(itemName(itemStrings, { kindStringId: id("3") })).toBe("Chest Armor");
  // A name outranks the kind.
  expect(itemName(itemStrings, { nameStringId: id("2"), kindStringId: id("5") })).toBe(
    "Allspice root",
  );
  expect(itemName(itemStrings, {})).toBe(en.catalog.itemFallback);
  expect(itemName(itemStrings, undefined)).toBe(en.catalog.itemFallback);
  expect(itemName(undefined, { kindStringId: id("3") })).toBe(en.catalog.itemFallback);
});
