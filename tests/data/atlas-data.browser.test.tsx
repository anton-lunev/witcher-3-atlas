import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Effect, Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import {
  AtlasData,
  allQuestsAtom,
  failureOf,
  featuresAtom,
  interiorsAtom,
  legendAtom,
  questsAtom,
  regionAtom,
  stringsAtom,
  useDataAtom,
  type ManifestError,
} from "../../src/data/atlas-data.ts";
import { LocaleTag, RegionId, StringId } from "../../src/data/schema.ts";
import { joinIndexAtom } from "../../src/saves/save-store.ts";
import { requestedUrls, serve } from "../browser.ts";

const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id);
const locale = (tag: string): LocaleTag => Schema.decodeSync(LocaleTag)(tag);
const FIXTURE_NAME = Schema.decodeSync(StringId)("9000000");
const MANIFEST_PATH = "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const MANIFEST_URL = `/${MANIFEST_PATH}`;
const UI_PATH = "data/ui-elements.eeeeeeeeeeeeeeee.json";
const UI_URL = `/${UI_PATH}`;

const ENTRY = {
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    {
      id: "fixture-land",
      manifest: MANIFEST_PATH,
      nameStringIds: ["9000000"],
    },
  ],
  locales: [{ tag: "en", table: "en", strings: "data/strings/en.bbbbbbbbbbbbbbbb.json" }],
  coverage: "data/coverage.cccccccccccccccc.json",
  legend: "data/legend.eeeeeeeeeeeeeeee.json",
};
const MANIFEST = {
  id: "fixture-land",
  gameWorld: "fixture_land",
  bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
  layers: [],
  controlPoints: [],
  files: { features: "features.dddddddddddddddd.json" },
};
const FEATURES = { region: "fixture-land", features: [] };
const STRINGS = { locale: "en", strings: { "9000000": "Fixture Land" } };

const ALL = {
  "/atlas.json": ENTRY,
  [MANIFEST_URL]: MANIFEST,
  "/data/regions/fixture-land/features.dddddddddddddddd.json": FEATURES,
  "/data/strings/en.bbbbbbbbbbbbbbbb.json": STRINGS,
};
const urls = (spy: ReturnType<typeof serve>): Array<string> => requestedUrls(spy).toSorted();
const serveUi = (body: unknown) =>
  serve({ ...ALL, "/atlas.json": { ...ENTRY, uiElements: UI_PATH }, [UI_URL]: body });
const withData = <A, E>(read: (data: AtlasData["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* read(yield* AtlasData);
    }).pipe(Effect.provide(AtlasData.layer)),
  );
const show = (node: ReactNode) =>
  render(<RegistryContext.Provider value={AtomRegistry.make()}>{node}</RegistryContext.Provider>);
const FIRST = "first";
const SECOND = "second";
const LEGEND_URL = "/data/legend.eeeeeeeeeeeeeeee.json";
const INTERIORS_URL = "/data/regions/fixture-land/interiors.ffffffffffffffff.json";
const LEGEND = {
  pinTypes: [{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }],
  categories: [{ id: "general" }],
};
const INTERIORS = {
  region: "fixture-land",
  interiors: [
    {
      id: "C0000000-00000000-00000000-00000001",
      kind: "entity",
      tags: [],
      position: { x: -80, y: -100, z: -5 },
      expansion: "base",
      floors: [],
      entrances: [],
      source: {
        bundle: "startup.bundle",
        depotPath: "levels/fixture_land/caves/cave.w2l",
        recordIndex: 1,
        contentHash: "0123456789abcdef",
      },
      evidence: { placement: "entity-position", footprint: "stored", entrances: "position" },
    },
  ],
};
const WITH_INTERIORS = {
  ...ALL,
  [MANIFEST_URL]: {
    ...MANIFEST,
    files: { ...MANIFEST.files, interiors: "interiors.ffffffffffffffff.json" },
  },
  [INTERIORS_URL]: INTERIORS,
};

function Region({ id, label }: { id: RegionId; label: string }) {
  const result = useAtomValue(regionAtom(id));
  const error = failureOf(result);
  const text = AsyncResult.isSuccess(result)
    ? `${label}: ${result.value.manifest.gameWorld} at ${result.value.baseUrl}`
    : error === undefined
      ? `${label}: loading`
      : `${label}: ${error._tag} ${error.url} ${detailOf(error)}`;
  return <p>{text}</p>;
}
function detailOf(error: ManifestError): string | number {
  switch (error._tag) {
    case "ManifestRequestError":
      return error.status;
    case "ManifestDecodeError":
      return "decode";
    case "ManifestNotListedError":
      return error.id;
  }
}
function Features({ id }: { id: RegionId }) {
  const result = useAtomValue(featuresAtom(id));
  const text = AsyncResult.isSuccess(result)
    ? `features: ${result.value.features.length}`
    : "features: waiting";
  return <p>{text}</p>;
}
function Strings({ tag }: { tag: LocaleTag }) {
  const result = useAtomValue(stringsAtom(tag));
  const text = AsyncResult.isSuccess(result)
    ? `string: ${result.value.strings[FIXTURE_NAME]}`
    : "strings: waiting";
  return <p>{text}</p>;
}

function Legend({ label }: { label: string }) {
  const result = useDataAtom(legendAtom);
  const text = AsyncResult.isSuccess(result)
    ? `${label}: ${result.value.pinTypes.length} types`
    : `${label}: waiting`;
  return <p>{text}</p>;
}
function Interiors({ id }: { id: RegionId }) {
  const result = useDataAtom(interiorsAtom(id));
  const text = AsyncResult.isSuccess(result)
    ? `interiors: ${result.value.interiors.length} in ${result.value.region}`
    : "interiors: waiting";
  return <p>{text}</p>;
}

function Quests({ id }: { id: RegionId }) {
  const result = useDataAtom(questsAtom(id));
  const text = AsyncResult.isSuccess(result)
    ? `quests: ${result.value.region} ${result.value.quests.length}`
    : "quests: waiting";
  return <p>{text}</p>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("the map, journal and save join share the same active region files", async () => {
  const quests = "quests.0123456789abcdef.json";
  const questUrl = "/data/regions/fixture-land/" + quests;
  const spy = serve({
    ...ALL,
    [MANIFEST_URL]: { ...MANIFEST, files: { ...MANIFEST.files, quests } },
    [questUrl]: { region: "fixture-land", quests: [] },
  });
  const registry = AtomRegistry.make();
  try {
    const features = featuresAtom(region("fixture-land"));
    registry.mount(features);
    await Effect.runPromise(
      Effect.all(
        [
          AtomRegistry.getResult(registry, features),
          AtomRegistry.getResult(registry, questsAtom(region("fixture-land"))),
          AtomRegistry.getResult(registry, allQuestsAtom),
          AtomRegistry.getResult(registry, joinIndexAtom),
        ],
        { concurrency: "unbounded" },
      ),
    );
    expect(urls(spy)).toEqual(
      [
        "/atlas.json",
        MANIFEST_URL,
        questUrl,
        "/data/regions/fixture-land/features.dddddddddddddddd.json",
      ].sort(),
    );
  } finally {
    registry.dispose();
  }
});

test("two readers of one region cause one request for each file", async () => {
  const spy = serve(ALL);
  await show(
    <>
      <Region id={region("fixture-land")} label="first" />
      <Region id={region("fixture-land")} label="second" />
      <Features id={region("fixture-land")} />
      <Strings tag={locale("en")} />
    </>,
  );
  await expect
    .element(page.getByText("first: fixture_land at /data/regions/fixture-land/"))
    .toBeVisible();
  await expect
    .element(page.getByText("second: fixture_land at /data/regions/fixture-land/"))
    .toBeVisible();
  await expect.element(page.getByText("features: 0")).toBeVisible();
  await expect.element(page.getByText("string: Fixture Land")).toBeVisible();
  expect(urls(spy)).toEqual(Object.keys(ALL).sort());
});

test("a wrong field type is a decode error and is not retried", async () => {
  const spy = serve({
    ...ALL,
    [MANIFEST_URL]: { ...MANIFEST, bounds: { ...MANIFEST.bounds, minX: "-256" } },
  });
  await show(<Region id={region("fixture-land")} label="bad" />);
  await expect
    .element(page.getByText(`bad: ManifestDecodeError ${MANIFEST_URL} decode`))
    .toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL]);
});

test("a body that is not JSON is a decode error and is not retried", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response("<!doctype html><title>Preview</title>"));
  await show(<Region id={region("fixture-land")} label="html" />);
  await expect
    .element(page.getByText("html: ManifestDecodeError /atlas.json decode"))
    .toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("an HTTP 404 is a request error after one retry", async () => {
  const spy = serve(ALL, { [MANIFEST_URL]: 404 });
  await show(<Region id={region("fixture-land")} label="gone" />);
  await expect
    .element(page.getByText(`gone: ManifestRequestError ${MANIFEST_URL} 404`))
    .toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL, MANIFEST_URL]);
});

test("a region the entry does not list fails without a request of its own", async () => {
  const spy = serve(ALL);
  await show(<Region id={region("atlantis")} label="unknown" />);
  await expect
    .element(page.getByText("unknown: ManifestNotListedError /atlas.json atlantis"))
    .toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("a network failure has status 0", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  await show(<Region id={region("fixture-land")} label="offline" />);
  await expect.element(page.getByText("offline: ManifestRequestError /atlas.json 0")).toBeVisible();
});

interface FailedThenServed {
  readonly file: string;
  readonly url: string;
  readonly read: (data: AtlasData["Service"]) => Effect.Effect<unknown, ManifestError>;
  readonly value: unknown;
  readonly requests: ReadonlyArray<string>;
}

test.each<FailedThenServed>([
  {
    file: "a manifest",
    url: MANIFEST_URL,
    read: (data) =>
      Effect.map(data.region(region("fixture-land")), (loaded) => loaded.manifest.gameWorld),
    value: "fixture_land",
    requests: ["/atlas.json", MANIFEST_URL, MANIFEST_URL, MANIFEST_URL],
  },
  {
    file: "an atlas.json",
    url: "/atlas.json",
    read: (data) => Effect.map(data.entry, (entry) => entry.gameBuild),
    value: "0.0.0.1",
    requests: ["/atlas.json", "/atlas.json", "/atlas.json"],
  },
])(
  "$file that failed is requested again on the next read",
  async ({ url, read, value, requests }) => {
    const spy = serve(ALL, { [url]: 500 });
    const [failed, loaded] = await withData((data) =>
      Effect.gen(function* () {
        const first = yield* Effect.flip(read(data));
        serve(ALL);
        return [first, yield* read(data)] as const;
      }),
    );
    expect(failed).toMatchObject({ _tag: "ManifestRequestError", url, status: 500 });
    expect(loaded).toBe(value);
    expect(urls(spy)).toEqual(requests);
  },
);

test("a locale the entry does not list fails without a request of its own", async () => {
  const spy = serve(ALL);
  const error = await withData((data) => Effect.flip(data.strings(locale("xx"))));
  expect(error).toMatchObject({ _tag: "ManifestNotListedError", url: "/atlas.json", id: "xx" });
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("any listed locale's strings and catalogue strings load, and an unlisted one fails for both", async () => {
  const RU = "data/strings/ru.1111111111111111.json";
  const RU_ITEMS = "data/strings/items-ru.2222222222222222.json";
  const spy = serve({
    ...ALL,
    "/atlas.json": {
      ...ENTRY,
      locales: [...ENTRY.locales, { tag: "ru", table: "ru", strings: RU, itemStrings: RU_ITEMS }],
    },
    [`/${RU}`]: { locale: "ru", strings: { "9000000": "Фикстурный край" } },
    [`/${RU_ITEMS}`]: { locale: "ru", strings: { "9000740": "Грифонья броня" } },
  });
  const [strings, catalog, unlisted] = await withData((data) =>
    Effect.all([
      data.strings(locale("ru")),
      data.catalogStrings(locale("ru")),
      Effect.flip(data.catalogStrings(locale("de"))),
    ]),
  );
  expect(strings).toEqual({ locale: "ru", strings: { "9000000": "Фикстурный край" } });
  expect(catalog.strings).toEqual({ "9000000": "Фикстурный край", "9000740": "Грифонья броня" });
  expect(unlisted).toMatchObject({ _tag: "ManifestNotListedError", id: "de" });
  expect(urls(spy)).toEqual(["/atlas.json", `/${RU_ITEMS}`, `/${RU}`]);
});

test("the interface elements are undefined, with no request, when the entry names none", async () => {
  const spy = serve(ALL);
  expect(await withData((data) => data.uiElements)).toBeUndefined();
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("the interface elements the entry names are requested and decoded", async () => {
  const UI_FILE = {
    sources: [],
    frames: [],
    symbols: [],
    bitmaps: [
      { name: "vignette", file: "data/ui/vignette.fedcba9876543210.webp", width: 512, height: 256 },
    ],
  };
  const spy = serveUi(UI_FILE);
  expect(await withData((data) => data.uiElements)).toEqual(UI_FILE);
  expect(urls(spy)).toEqual(["/atlas.json", UI_URL]);
});

test("a body that is not an interface elements file is a decode error", async () => {
  serveUi({ sources: [], frames: [], symbols: [], bitmaps: [{ name: "nothing" }] });
  expect(await withData((data) => Effect.flip(data.uiElements))).toMatchObject({
    _tag: "ManifestDecodeError",
    url: UI_URL,
  });
});

test("the pin symbols are undefined, with no request, when the entry names none", async () => {
  const spy = serve(ALL);
  expect(await withData((data) => data.pinSymbols)).toBeUndefined();
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("the pin symbols the entry names are requested once and decoded", async () => {
  const PIN_SYMBOLS_PATH = "data/pin-symbols.0123456789abcdef.json";
  const PIN_SYMBOLS = {
    source: {
      bundle: "content0.bundle",
      depotPath: "gameplay/gui_new/swf/worldmap.redswf",
      recordIndex: 0,
      contentHash: "0123456789abcdef",
    },
    spriteClass: "MapPin",
    symbols: [],
  };
  const spy = serve({
    ...ALL,
    "/atlas.json": { ...ENTRY, pinSymbols: PIN_SYMBOLS_PATH },
    [`/${PIN_SYMBOLS_PATH}`]: PIN_SYMBOLS,
  });
  expect(await withData((data) => data.pinSymbols)).toEqual(PIN_SYMBOLS);
  expect(urls(spy)).toEqual(["/atlas.json", `/${PIN_SYMBOLS_PATH}`]);
});

test("a manifest read twice in sequence is requested once", async () => {
  const spy = serve(ALL);
  await withData((data) =>
    Effect.andThen(data.region(region("fixture-land")), data.region(region("fixture-land"))),
  );
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL]);
});

test("two readers of the legend cause one request", async () => {
  const spy = serve({ ...ALL, [LEGEND_URL]: LEGEND });
  await show(
    <>
      <Legend label={FIRST} />
      <Legend label={SECOND} />
    </>,
  );
  await expect.element(page.getByText("first: 2 types")).toBeVisible();
  await expect.element(page.getByText("second: 2 types")).toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json", LEGEND_URL]);
});

test("the interiors of a region come from the file its manifest names", async () => {
  const spy = serve(WITH_INTERIORS);
  await show(<Interiors id={region("fixture-land")} />);
  await expect.element(page.getByText("interiors: 1 in fixture-land")).toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json", INTERIORS_URL, MANIFEST_URL]);
});

test("a region without an interiors file has an empty index and causes no request for one", async () => {
  const spy = serve(ALL);
  await show(<Interiors id={region("fixture-land")} />);
  await expect.element(page.getByText("interiors: 0 in fixture-land")).toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL]);
});

test("a region with a quest file loads it from beside its manifest", async () => {
  const spy = serve({
    ...ALL,
    [MANIFEST_URL]: {
      ...MANIFEST,
      files: { ...MANIFEST.files, quests: "quests.0123456789abcdef.json" },
    },
    "/data/regions/fixture-land/quests.0123456789abcdef.json": {
      region: "fixture-land",
      quests: [],
    },
  });
  await show(<Quests id={region("fixture-land")} />);
  await expect.element(page.getByText("quests: fixture-land 0")).toBeVisible();
  expect(urls(spy)).toEqual([
    "/atlas.json",
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
    "/data/regions/fixture-land/quests.0123456789abcdef.json",
  ]);
});

test("a region without a quest file has no quests and asks for nothing more", async () => {
  const spy = serve(ALL);
  await show(<Quests id={region("fixture-land")} />);
  await expect.element(page.getByText("quests: fixture-land 0")).toBeVisible();
  expect(urls(spy)).toEqual([
    "/atlas.json",
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
  ]);
});
