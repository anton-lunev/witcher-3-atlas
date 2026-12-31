import { Effect, Schema } from "effect";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { fastDecodeJson } from "../../src/data/fast-validate.ts";
import { decodeManifest, prepareRegionDecoders } from "../../src/data/manifest.ts";
import {
  ContainersFile,
  FeaturesFile,
  HerbsFile,
  InteriorIndex,
  MerchantsFile,
  PinSymbolsFile,
  QuestIndex,
  StringsFile,
} from "../../src/data/schema.ts";
import { FIXTURE_INTERIORS } from "../builders.ts";
import {
  buildSyntheticContainersJson,
  buildSyntheticHerbsJson,
  buildSyntheticStringsJson,
} from "./synthetic-manifests.ts";

beforeAll(prepareRegionDecoders);

afterEach(() => {
  vi.unstubAllGlobals();
});

const validPayloads = {
  StringsFile: {
    schema: StringsFile,
    data: {
      locale: "en",
      strings: { "100": "Novigrad", "200": "Velen" },
      gameUi: { "ui.title": "100" },
    },
  },
  FeaturesFile: {
    schema: FeaturesFile,
    data: {
      region: "velen-novigrad",
      features: [
        {
          id: "velen-novigrad/RoadSign/a",
          sourceTag: "a",
          kind: "pin",
          pinType: "RoadSign",
          position: { x: 1.5, y: -2.5, z: 3 },
          teleportPosition: { x: 2, y: -2, z: 3 },
          nameStringId: "100",
          descriptionStringId: "200",
          floorId: "velen-novigrad/int.0",
          pairedMerchants: ["velen-novigrad/m1"],
          expansion: "base",
          source: { bundle: "b", depotPath: "p", recordIndex: 0, contentHash: "h" },
        },
      ],
    },
  },
  ContainersFile: {
    schema: ContainersFile,
    data: {
      region: "velen-novigrad",
      layers: [{ bundle: "b", depotPath: "l.w2l", contentHash: "h" }],
      templates: [
        {
          path: "chest.w2ent",
          params: [
            {
              tables: [{ table: "t1", chance: 50 }],
              use: { min: 1, max: 2 },
              alwaysPresent: true,
            },
          ],
          pick: { min: 1, max: 1 },
          nameStringId: "100",
        },
      ],
      floors: [{ interior: "int_1", floor: "int_1.0" }],
      containers: [
        {
          id: "velen-novigrad/c1",
          sourceTag: "tag",
          className: "W3Container",
          kind: "chest",
          position: { x: 1, y: 2, z: 3 },
          template: 0,
          pick: { min: 1, max: 2 },
          placed: ["t1"],
          notable: [
            { _tag: "TreasureHunt" },
            { _tag: "PinnedByGame", featureId: "f1", distance: 1.5 },
            { _tag: "GuaranteedTreasure", entries: [{ table: "t1", item: "sword" }] },
          ],
          badges: ["quest", "relic"],
          flags: ["locked"],
          key: "key_1",
          factOnOpen: "opened_c1",
          openedFact: "opened_c1",
          floor: 0,
          pins: ["velen-novigrad/TreasureHuntMappin/p1"],
          expansion: "blood-and-wine",
          source: { layer: 0, chunk: 1 },
        },
      ],
      total: 100,
    },
  },
  MerchantsFile: {
    schema: MerchantsFile,
    data: {
      region: "velen-novigrad",
      pinTypes: [{ pinType: "Shopkeeper", nameStringId: "100", descriptionStringId: "200" }],
      merchants: [
        {
          id: "velen-novigrad/m1",
          template: "m.w2ent",
          pinType: "Shopkeeper",
          pinTypes: ["Shopkeeper"],
          nameStringId: "100",
          craftsman: [{ type: "Smith", level: "Master" }],
          stock: ["t1"],
          funds: "Rich",
          expansion: "hearts-of-stone",
          location: {
            _tag: "ActionPoint",
            position: { x: 1, y: 2, z: 3 },
            tag: "ap",
            layer: "l.w2l",
            schedule: "day",
          },
          conditions: [
            { _tag: "Fact", fact: "f", operator: ">=", value: 1 },
            { _tag: "EncounterPhase", phase: "p", first: true },
            { _tag: "StoryPhase", phase: "s" },
            { _tag: "CreatureGroup", group: "g" },
            { _tag: "HiddenLayer", layer: "l" },
            { _tag: "DisabledEncounter" },
            { _tag: "Other", className: "X" },
          ],
          availability: "new-game",
          interior: { instanceId: "i1", floorId: "i1.0" },
          alternatives: [
            {
              location: { _tag: "Cached", position: { x: 4, y: 5, z: 6 }, phase: "alt" },
              conditions: [],
              availability: "story",
              source: { _tag: "Community", bundle: "b", depotPath: "c", entry: 0, entity: 1 },
            },
            {
              location: { _tag: "EncounterArea", centre: { x: 7, y: 8, z: 9 } },
              conditions: [],
              availability: "story",
              source: {
                _tag: "Encounter",
                bundle: "b",
                depotPath: "e",
                chunk: 0,
                definition: "d",
                spawnTree: "st",
              },
            },
            {
              location: { _tag: "Unresolved", reason: "no-position", tag: "t" },
              conditions: [],
              availability: "story",
              source: { _tag: "Encounter", bundle: "b", depotPath: "e", chunk: 1, definition: "d" },
            },
          ],
          source: { _tag: "Encounter", bundle: "b", depotPath: "e", chunk: 0, definition: "d" },
        },
      ],
    },
  },
  InteriorIndex: {
    schema: InteriorIndex,
    data: {
      region: "velen-novigrad",
      interiors: FIXTURE_INTERIORS,
      levelImages: [
        {
          interior: "int_0",
          level: 0,
          image: { path: "plans/a.webp", width: 256, height: 128 },
          centre: { x: 1, y: 2 },
          metresPerPixel: 0.25,
        },
      ],
    },
  },
  QuestIndex: {
    schema: QuestIndex,
    data: {
      region: "velen-novigrad",
      levelLabelStringId: "100",
      quests: [
        {
          id: "q1",
          type: "main",
          titleStringId: "100",
          expansion: "base",
          journal: { bundle: "b", depotPath: "q.journal" },
          level: 5,
          chainLevel: 5,
          descriptionStringIds: ["100"],
          after: [{ quest: "q0", titleStringId: "200" }],
          part: 1,
          starts: [
            {
              marker: "quest-available",
              graph: { bundle: "b", depotPath: "g.w2phase", index: 0 },
              location: {
                _tag: "ConditionalTarget",
                condition: "disabled-at-start",
                target: {
                  _tag: "Point",
                  tag: "t",
                  position: { x: 1, y: 2, z: 3 },
                  featureId: "f1",
                  floorId: "fl1",
                  evidence: { join: "layer-entity", bundle: "b", depotPath: "l", index: 0 },
                },
              },
              pin: "QuestAvailable",
              attribution: "playing-graph",
              phase: {
                name: "p",
                rule: "graph-setter",
                setter: { bundle: "b", depotPath: "s", index: 2 },
              },
            },
          ],
          objectives: [
            {
              id: "o1",
              order: 0,
              stage: 1,
              branch: -1,
              textStringId: "200",
              count: 3,
              playOrder: 0,
              orderUnknown: true,
              locations: [
                {
                  _tag: "SearchArea",
                  tag: "sa",
                  centre: { x: 1, y: 2, z: 3 },
                  radius: 10,
                  floorId: "fl1",
                  evidence: { join: "community-phase", bundle: "b", depotPath: "c", index: 1 },
                },
                {
                  _tag: "MobileTarget",
                  entityTag: "npc",
                  knownPositions: [{ x: 1, y: 2, z: 3 }],
                  evidence: [{ join: "community", bundle: "b", depotPath: "c", index: 0 }],
                },
                { _tag: "Unresolved", reason: "no-tag", tag: "u" },
              ],
            },
          ],
        },
      ],
    },
  },
  PinSymbolsFile: {
    schema: PinSymbolsFile,
    data: {
      source: { bundle: "b", depotPath: "p", recordIndex: 0, contentHash: "h" },
      spriteClass: "MapPin",
      symbols: [
        {
          id: "RoadSign",
          viewBox: [-10, -20, 40, 40],
          map: {
            files: [
              "data/pins/RoadSign-map.0123456789abcdef.svg",
              "data/pins/RoadSign-map.0123456789abcdef.svg",
              "data/pins/RoadSign-map.0123456789abcdef.svg",
            ],
            width: 24,
            height: 24,
            anchor: [0.5, 0.5],
          },
          legend: {
            files: [
              "data/pins/RoadSign-legend.0123456789abcdef.png",
              "data/pins/RoadSign-legend.0123456789abcdef.webp",
              "data/pins/RoadSign-legend.0123456789abcdef.svg",
            ],
            width: 18,
            height: 18,
            anchor: [0.5, 0.5],
          },
        },
      ],
    },
  },
  HerbsFile: {
    schema: HerbsFile,
    data: {
      region: "velen-novigrad",
      kinds: [
        { item: "Celandine", nameStringId: "100", tables: ["t"], templates: ["p"], count: 2 },
      ],
      floors: [{ interior: "i1", floor: "i1.0" }],
      points: { x: [1, 2], y: [3, 4], z: [5, 6] },
      inside: [[0, 0]],
      tags: ["t1", "t2"],
      alsoTags: [[1, "t3"]],
    },
  },
} as const;

test.each(Object.entries(validPayloads))(
  "%s fast-validates and matches Schema.decodeSync",
  async (_, { schema, data }) => {
    const text = JSON.stringify(data);
    const expected = Schema.decodeSync(Schema.fromJsonString(schema))(text);
    const fast = fastDecodeJson(schema, text);
    expect(fast).toEqual(expected);
    const decoded = await Effect.runPromise(decodeManifest(schema, text));
    expect(decoded).toEqual(expected);
  },
);

test("excess properties fall back to Effect Schema and are stripped identically", async () => {
  const withExtra = JSON.stringify({ ...validPayloads.FeaturesFile.data, extraKey: 123 });
  expect(fastDecodeJson(FeaturesFile, withExtra)).toBeUndefined();
  const expected = Schema.decodeSync(Schema.fromJsonString(FeaturesFile))(withExtra);
  const decoded = await Effect.runPromise(decodeManifest(FeaturesFile, withExtra));
  expect(decoded).toEqual(expected);
  expect("extraKey" in decoded).toBe(false);
});

test.each([
  ["StringsFile bad key", StringsFile, JSON.stringify({ locale: "en", strings: { abc: "x" } })],
  [
    "StringsFile bad gameUi",
    StringsFile,
    JSON.stringify({ locale: "en", strings: {}, gameUi: { a: "nope" } }),
  ],
  [
    "ContainersFile bad template index",
    ContainersFile,
    JSON.stringify({
      ...validPayloads.ContainersFile.data,
      containers: [{ ...validPayloads.ContainersFile.data.containers[0], template: 5 }],
    }),
  ],
  [
    "ContainersFile mismatched openedFact",
    ContainersFile,
    JSON.stringify({
      ...validPayloads.ContainersFile.data,
      containers: [{ ...validPayloads.ContainersFile.data.containers[0], openedFact: "other" }],
    }),
  ],
  [
    "ContainersFile openedFact None",
    ContainersFile,
    JSON.stringify({
      ...validPayloads.ContainersFile.data,
      containers: [
        {
          ...validPayloads.ContainersFile.data.containers[0],
          factOnOpen: "None",
          openedFact: "None",
        },
      ],
    }),
  ],
  [
    "QuestIndex level 0",
    QuestIndex,
    JSON.stringify({
      ...validPayloads.QuestIndex.data,
      quests: [{ ...validPayloads.QuestIndex.data.quests[0], level: 0 }],
    }),
  ],
  [
    "HerbsFile bad count sum",
    HerbsFile,
    JSON.stringify({
      ...validPayloads.HerbsFile.data,
      kinds: [{ ...validPayloads.HerbsFile.data.kinds[0], count: 1 }],
    }),
  ],
  [
    "HerbsFile out-of-range inside floor",
    HerbsFile,
    JSON.stringify({ ...validPayloads.HerbsFile.data, inside: [[0, 2]] }),
  ],
  [
    "PinSymbolsFile bad art path",
    PinSymbolsFile,
    JSON.stringify({
      ...validPayloads.PinSymbolsFile.data,
      symbols: [
        {
          ...validPayloads.PinSymbolsFile.data.symbols[0],
          map: {
            ...validPayloads.PinSymbolsFile.data.symbols[0].map,
            files: ["bad.svg", "bad.svg", "bad.svg"],
          },
        },
      ],
    }),
  ],
  ["invalid JSON", FeaturesFile, "{broken"],
])("%s falls back and fails with the exact Effect Schema error", async (_, schema, text) => {
  expect(fastDecodeJson(schema, text)).toBeUndefined();
  const expected = await Effect.runPromise(
    Effect.flip(Schema.decodeEffect(Schema.fromJsonString(schema))(text)),
  );
  const actual = await Effect.runPromise(Effect.flip(decodeManifest(schema, text)));
  expect(actual).toBe(String(expected));
});

test("large startup manifests decode on the fast path without spawning a worker", async () => {
  const WorkerSpy = vi.fn(() => {
    throw new Error("Worker should not be constructed for fast-validated startup manifests");
  });
  vi.stubGlobal("Worker", WorkerSpy);
  const largeInteriors = JSON.stringify({
    region: "velen-novigrad",
    interiors: Array.from({ length: 300 }, () => FIXTURE_INTERIORS).flat(),
  });
  expect(largeInteriors.length).toBeGreaterThan(512 * 1024);
  await Promise.all([
    Effect.runPromise(decodeManifest(StringsFile, buildSyntheticStringsJson(12000))),
    Effect.runPromise(decodeManifest(InteriorIndex, largeInteriors)),
    Effect.runPromise(decodeManifest(ContainersFile, buildSyntheticContainersJson())),
    Effect.runPromise(decodeManifest(HerbsFile, buildSyntheticHerbsJson())),
  ]);
  expect(WorkerSpy).not.toHaveBeenCalled();
});
