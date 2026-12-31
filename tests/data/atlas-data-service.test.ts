import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { type AtlasData, type ManifestError } from "../../src/data/atlas-data.ts";
import { FIXTURE_INTERIORS } from "../builders.ts";
import { serve } from "../serve.ts";
import {
  ALL,
  ENTRY,
  MANIFEST,
  MANIFEST_URL,
  UI_URL,
  locale,
  region,
  serveUi,
  urls,
  withData,
} from "./atlas-data-fixture.ts";

const INTERIORS_URL = "/data/regions/fixture-land/interiors.ffffffffffffffff.json";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

test("an atlas without artwork makes no requests for interface elements or pin symbols", async () => {
  const spy = serve(ALL);
  expect(await withData((data) => Effect.all([data.uiElements, data.pinSymbols]))).toEqual([
    undefined,
    undefined,
  ]);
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

test.each([
  ["/fixture-land", "low"],
  ["/fixture-land?x=30&y=40&res=1&tilt=52&turn=0", "low"],
  ["/fixture-land?floor=cave.t", "auto"],
  ["/fixture-land?sel=cave", "auto"],
  ["/ru/bestiary/griffins", "auto"],
])(
  "a visit to %s gives the interior overlay %s priority without delaying the base map",
  async (path, priority) => {
    vi.stubGlobal("location", new URL(path, "https://atlas.test/"));
    const spy = serve({
      ...ALL,
      [MANIFEST_URL]: {
        ...MANIFEST,
        files: { ...MANIFEST.files, interiors: "interiors.ffffffffffffffff.json" },
      },
      [INTERIORS_URL]: { region: "fixture-land", interiors: FIXTURE_INTERIORS },
    });
    const id = region("fixture-land");
    await withData((data) =>
      Effect.all([data.features(id), data.interiors(id)], { concurrency: "unbounded" }),
    );
    expect(spy.mock.calls).toHaveLength(4);
    for (const [url, options] of spy.mock.calls)
      expect(options?.priority).toBe(url === INTERIORS_URL ? priority : "auto");
  },
);

test("a region loads its interiors beside its manifest", async () => {
  const interiors = { region: "fixture-land", interiors: FIXTURE_INTERIORS };
  const spy = serve({
    ...ALL,
    [MANIFEST_URL]: {
      ...MANIFEST,
      files: { ...MANIFEST.files, interiors: "interiors.ffffffffffffffff.json" },
    },
    [INTERIORS_URL]: interiors,
  });
  expect(await withData((data) => data.interiors(region("fixture-land")))).toEqual(interiors);
  expect(urls(spy)).toEqual(["/atlas.json", INTERIORS_URL, MANIFEST_URL]);
});

test("a region with no interior or quest files returns empty lists without extra requests", async () => {
  const spy = serve(ALL);
  const id = region("fixture-land");
  expect(await withData((data) => Effect.all([data.interiors(id), data.quests(id)]))).toEqual([
    { region: id, interiors: [] },
    { region: id, quests: [] },
  ]);
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL]);
});
