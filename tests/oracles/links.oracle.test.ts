// The router must preserve a legal link and discard only the invalid or losing fields.
// The wire uses Unicode scalar values and JSON numbers, so -0 on the camera reopens as 0.
import { oracleProperty } from "@tanstack/oracles";
import { createMemoryHistory } from "@tanstack/react-router";
import { Schema } from "effect";
import fc from "fast-check";
import { StringId } from "../../src/data/schema.ts";
import { createAppRouter, regionRoute } from "../../src/router.tsx";
import {
  cameraOf,
  itemOf,
  itemParam,
  itemsOf,
  itemsParam,
  oneSelection,
  parseRegionSearch,
} from "../../src/state/url.ts";
import { WOLF } from "../monsters/data.ts";
import { campaign, observation } from "./observation.ts";

const { parseSearch, stringifySearch } = createAppRouter({
  history: createMemoryHistory(),
}).options;
const validate = regionRoute.options.validateSearch as typeof parseRegionSearch;
const wire = (query: string) => validate(parseSearch!(query));
const present = (fields: Record<string, unknown>) =>
  Object.entries(fields).filter(([, v]) => v !== undefined);
const id = fc.string({ unit: "binary", maxLength: 32 });
const u32 = fc.integer({ min: 0, max: 0xffff_ffff });
const authority = "docs/ui.md §§6.22, 6.25, 6.27 and tests/state/url.test.ts";

oracleProperty({
  id: "links.roundtrip",
  owns: ["src/state/url.ts#parseRegionSearch", "src/router.tsx#regionRoute"],
  law: {
    statement: "Writing a region link and following it preserves its fields in canonical order.",
    authority,
    limits: "Internal region query, before the public entity path rewrite. No lone surrogates.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({ name: id, place: fc.boolean(), single: fc.boolean(), n: u32 }),
    states: ["pin", "start"],
    constructed: [
      { name: "quoted", enters: ["pin"], build: (h) => ({ ...h, name: "null", place: true }) },
      {
        name: "delimiters",
        enters: ["start"],
        build: (h) => ({ ...h, name: "?#&+🐺", place: false }),
      },
    ],
  },
  // The entry sequence is the contract order. Present it backwards to the writer.
  resolve: ({ name, place, single, n }) =>
    Object.entries({
      x: -2.75,
      y: n,
      res: 0.125,
      ...(place ? { sel: name } : {}),
      floor: name,
      quest: name,
      ...(place ? {} : { start: name }),
      ...(single ? { item: n } : { items: [n, n] }),
      monster: WOLF,
      entity: "items/sword-1",
    }),
  reached: (entries) => [entries.some(([key]) => key === "sel") ? "pin" : "start"],
  model: (entries) => entries,
  driver: (entries, observe) => {
    const query = stringifySearch!(parseRegionSearch(Object.fromEntries(entries.toReversed())));
    const opened = wire(query);
    observe(
      "fields",
      [...new URLSearchParams(query).keys()].map((key) => [key, Reflect.get(opened, key)]),
    );
  },
  ...observation("fields", "quoted", "JSON-looking ID lost", []),
});

oracleProperty({
  id: "links.validation",
  owns: ["src/state/url.ts#parseRegionSearch", "src/state/url.ts#cameraOf"],
  law: {
    statement:
      "Each bad field drops alone. A camera needs both finite coordinates and a positive finite resolution.",
    authority,
    limits: "Decoded parameters, before map constraints.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({
      x: fc.option(fc.double(), { nil: undefined }),
      y: fc.option(fc.double(), { nil: undefined }),
      res: fc.option(fc.double(), { nil: undefined }),
      bad: fc.constantFrom(null, undefined, "east", false),
    }),
    states: ["partial", "complete"],
    constructed: [
      { name: "zero", enters: ["partial"], build: (h) => ({ ...h, x: 0, y: 1, res: 0 }) },
      { name: "origin", enters: ["complete"], build: (h) => ({ ...h, x: 0, y: 0, res: 1 }) },
      {
        name: "no east",
        enters: ["partial"],
        build: (h) => ({ ...h, x: undefined, y: 0, res: 1 }),
      },
      {
        name: "no north",
        enters: ["partial"],
        build: (h) => ({ ...h, x: 0, y: undefined, res: 1 }),
      },
    ],
  },
  resolve: (h) => h,
  model: ({ x, y, res }) => {
    const fields = Object.entries({ x, y, res }).filter(
      ([key, value]) =>
        value !== undefined && Number.isFinite(value) && (key !== "res" || value > 0),
    );
    return [
      fields,
      fields.length === 3 ? { x, y, res } : undefined,
      [
        "x",
        "y",
        "res",
        "tilt",
        "turn",
        "sel",
        "floor",
        "quest",
        "start",
        "item",
        "items",
        "monster",
        "entity",
        "layer",
      ],
    ];
  },
  reached: (_, __, [, camera]) => [camera === undefined ? "partial" : "complete"],
  driver: ({ bad, ...camera }, observe) => {
    const parsed = parseRegionSearch({
      ...camera,
      monster: bad,
      entity: bad,
      layer: "regional",
      start: [],
      floor: 5,
      quest: null,
      sel: 42,
      item: bad,
      items: [bad],
    });
    observe("camera", [present(parsed), cameraOf(parsed), Object.keys(parsed)]);
  },
  ...observation("camera", "zero", "zero resolution accepted", [
    [
      ["x", 0],
      ["y", 1],
      ["res", 0],
    ],
    { x: 0, y: 1, res: 0 },
    [
      "x",
      "y",
      "res",
      "tilt",
      "turn",
      "sel",
      "floor",
      "quest",
      "start",
      "item",
      "items",
      "monster",
      "entity",
      "layer",
    ],
  ]),
});

oracleProperty({
  id: "links.conflicts",
  owns: [
    "src/state/url.ts#parseRegionSearch",
    "src/state/url.ts#oneSelection",
    "src/router.tsx#regionRoute",
  ],
  law: {
    statement:
      "On arrival sel beats start and item beats items. A later explicit choice replaces its peer, and a camera write preserves the winners.",
    authority,
    limits: "Valid choices or absent fields. Unknown IDs still name a selection.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({
      pin: fc.option(id, { nil: undefined }),
      start: id,
      item: fc.option(u32, { nil: undefined }),
      items: fc.array(u32, { minLength: 1, maxLength: 5 }),
    }),
    states: ["both", "neither"],
    constructed: [
      { name: "two conflicts", enters: ["both"], build: (h) => ({ ...h, pin: "", item: 0 }) },
      {
        name: "fallback",
        enters: ["neither"],
        build: (h) => ({ ...h, pin: undefined, item: undefined }),
      },
    ],
  },
  resolve: (h) => h,
  reached: ({ pin, item }) =>
    pin !== undefined && item !== undefined
      ? ["both"]
      : pin === undefined && item === undefined
        ? ["neither"]
        : [],
  model: ({ pin, start, item, items }) => {
    const chosen = item === undefined ? { items } : { item };
    const arrival = { ...(pin === undefined ? { start } : { sel: pin }), ...chosen };
    return [
      arrival,
      { x: 1, ...arrival },
      { x: 1, start, ...chosen },
      { x: 1, sel: pin ?? start, ...chosen },
    ].map(Object.entries);
  },
  driver: ({ pin, start, item, items }, observe) => {
    const first = wire(stringifySearch!({ items, item, start, sel: pin }));
    const moved = parseRegionSearch({ ...first, ...oneSelection({ x: 1 }) });
    const last = parseRegionSearch({
      ...moved,
      ...oneSelection({ start: parseRegionSearch({ start }).start }),
    });
    const backToPin = parseRegionSearch({
      ...last,
      ...oneSelection({ sel: parseRegionSearch({ sel: pin ?? start }).sel }),
    });
    observe("choices", [first, moved, last, backToPin].map(present));
  },
  ...observation("choices", "two conflicts", "hidden start survives", [
    [
      ["sel", ""],
      ["start", "q"],
    ],
  ]),
});

const spelling = fc.constantFrom(
  "plain",
  "padded",
  "exponent",
  "fraction",
  "negative",
  "overflow",
  "huge",
);
oracleProperty({
  id: "links.decimal",
  owns: [
    "src/state/url.ts#itemParam",
    "src/state/url.ts#itemsParam",
    "src/state/url.ts#parseAtlasSearch",
    "src/state/url.ts#parseRegionSearch",
    "src/router.tsx#createAppRouter",
  ],
  law: {
    statement:
      "Only canonical unsigned 32-bit decimal IDs survive as item or within items, including on a round trip from a game string.",
    authority,
    limits: "Single query occurrence per field, JSON arrays.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({ n: u32, kind: spelling }),
    states: ["valid", "invalid"],
    constructed: [
      {
        name: "maximum",
        enters: ["valid"],
        build: (h) => ({ ...h, kind: "plain", n: 4294967295 }),
      },
      { name: "one over", enters: ["invalid"], build: (h) => ({ ...h, kind: "overflow", n: 0 }) },
      { name: "padded", enters: ["invalid"], build: (h) => ({ ...h, kind: "padded" }) },
      { name: "exponent", enters: ["invalid"], build: (h) => ({ ...h, kind: "exponent" }) },
      {
        name: "negative zero",
        enters: ["invalid"],
        build: (h) => ({ ...h, kind: "negative", n: 0 }),
      },
      { name: "fraction", enters: ["invalid"], build: (h) => ({ ...h, kind: "fraction" }) },
    ],
  },
  resolve: ({ n, kind }) =>
    ({
      plain: String(n),
      padded: "0" + n,
      exponent: n + "e0",
      fraction: n + ".0",
      negative: "-" + n,
      overflow: String(4294967296 + n),
      huge: "9007199254740993",
    })[kind],
  // A decimal string names an ID only when it is exactly the unsigned conversion's spelling.
  model: (text) =>
    text === String(Number(text) >>> 0)
      ? [text, ["1", text], text, ["1", text], undefined]
      : [undefined, undefined, undefined, undefined, ["7"]],
  reached: (_, __, [first]) => [first === undefined ? "invalid" : "valid"],
  driver: (text, observe) => {
    const game = /^\d+$/u.test(text) ? Schema.decodeSync(StringId)(text) : undefined;
    observe("decimal", [
      itemOf(wire("?item=" + text)),
      itemsOf(wire("?items=[1," + text + "]")),
      game === undefined ? undefined : itemOf({ item: itemParam(game) }),
      game === undefined
        ? undefined
        : itemsOf({ items: itemsParam([Schema.decodeSync(StringId)("1"), game]) }),
      itemsOf(wire("?item=" + text + "&items=[7]")),
    ]);
  },
  ...observation("decimal", "padded", "leading zero stripped", ["1", ["1", "1"], "1"]),
});

oracleProperty({
  id: "links.list",
  owns: ["src/state/url.ts#parseRegionSearch", "src/state/url.ts#itemsOf"],
  law: {
    statement:
      "A list keeps duplicates and order for 1 to 100 IDs and drops as a whole outside those lengths.",
    authority,
    limits: "Lists of valid u32 values up to length 102.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.array(u32, { maxLength: 102 }),
    states: ["empty", "one", "full", "over"],
    constructed: [
      ["empty", 0],
      ["one", 1],
      ["full", 100],
      ["over", 101],
    ].map(([name, length]) => ({
      name: String(name),
      enters: [String(name)],
      build: () => Array.from({ length: Number(length) }, (_, i) => i % 3),
    })),
  },
  resolve: (h) => h,
  reached: (h) =>
    h.length === 0
      ? ["empty"]
      : h.length === 1
        ? ["one"]
        : h.length === 100
          ? ["full"]
          : h.length > 100
            ? ["over"]
            : [],
  model: (h) => (h.length > 0 && h.length <= 100 ? h.map(String) : undefined),
  driver: (items, observe) => observe("list", itemsOf(wire("?items=" + JSON.stringify(items)))),
  ...observation("list", "full", "truncation", ["0", "1"]),
});
