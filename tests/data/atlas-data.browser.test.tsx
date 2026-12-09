import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Effect, Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import {
  AtlasData,
  failureOf,
  featuresAtom,
  regionAtom,
  stringsAtom,
} from "../../src/data/atlas-data.ts";
import { LocaleTag, RegionId, StringId } from "../../src/data/schema.ts";

const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id);
const locale = (tag: string): LocaleTag => Schema.decodeSync(LocaleTag)(tag);
const FIXTURE_NAME = Schema.decodeSync(StringId)("9000000");
const MANIFEST_URL = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";

const ENTRY = {
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    {
      id: "fixture-land",
      manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
      nameStringIds: ["9000000"],
    },
  ],
  locales: [{ tag: "en", table: "en", strings: "data/strings/en.bbbbbbbbbbbbbbbb.json" }],
  coverage: "data/coverage.cccccccccccccccc.json",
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

const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);
const serve = (
  files: Readonly<Record<string, unknown>>,
  status: Readonly<Record<string, number>> = {},
) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = urlOf(input);
    if (url in status) return new Response("no", { status: status[url]! });
    if (url in files) return new Response(JSON.stringify(files[url]));
    return new Response("no", { status: 404 });
  });
const ALL = {
  "/atlas.json": ENTRY,
  [MANIFEST_URL]: MANIFEST,
  "/data/regions/fixture-land/features.dddddddddddddddd.json": FEATURES,
  "/data/strings/en.bbbbbbbbbbbbbbbb.json": STRINGS,
};
const urls = (spy: ReturnType<typeof serve>): Array<string> =>
  spy.mock.calls.map((call) => urlOf(call[0])).sort();
const withService = <A, E>(program: Effect.Effect<A, E, AtlasData>) =>
  Effect.runPromise(program.pipe(Effect.provide(AtlasData.layer)));
const show = (node: ReactNode) =>
  render(<RegistryContext.Provider value={AtomRegistry.make()}>{node}</RegistryContext.Provider>);

function Region({ id, label }: { id: RegionId; label: string }) {
  const result = useAtomValue(regionAtom(id));
  const error = failureOf(result);
  const text = AsyncResult.isSuccess(result)
    ? `${label}: ${result.value.manifest.gameWorld} at ${result.value.baseUrl}`
    : error === undefined
      ? `${label}: loading`
      : `${label}: ${error._tag} ${error.url} ${error._tag === "ManifestRequestError" ? error.status : "decode"}`;
  return <p>{text}</p>;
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

afterEach(() => {
  vi.restoreAllMocks();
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
    .element(page.getByText("unknown: ManifestRequestError /atlas.json#atlantis 404"))
    .toBeVisible();
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("a network failure has status 0", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  await show(<Region id={region("fixture-land")} label="offline" />);
  await expect.element(page.getByText("offline: ManifestRequestError /atlas.json 0")).toBeVisible();
});

test("a manifest that failed is requested again on the next read", async () => {
  const spy = serve(ALL, { [MANIFEST_URL]: 500 });
  const [first, second] = await withService(
    Effect.gen(function* () {
      const data = yield* AtlasData;
      const failed = yield* Effect.flip(data.region(region("fixture-land")));
      serve(ALL);
      const loaded = yield* data.region(region("fixture-land"));
      return [failed, loaded] as const;
    }),
  );
  expect(first).toMatchObject({ _tag: "ManifestRequestError", url: MANIFEST_URL, status: 500 });
  expect(second.manifest.gameWorld).toBe("fixture_land");
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL, MANIFEST_URL, MANIFEST_URL]);
});

test("an atlas.json that failed is requested again on the next read", async () => {
  const spy = serve(ALL, { "/atlas.json": 500 });
  const [first, second] = await withService(
    Effect.gen(function* () {
      const data = yield* AtlasData;
      const failed = yield* Effect.flip(data.entry);
      serve(ALL);
      const loaded = yield* data.entry;
      return [failed, loaded] as const;
    }),
  );
  expect(first).toMatchObject({ _tag: "ManifestRequestError", url: "/atlas.json", status: 500 });
  expect(second.gameBuild).toBe("0.0.0.1");
  expect(urls(spy)).toEqual(["/atlas.json", "/atlas.json", "/atlas.json"]);
});

test("a locale the entry does not list fails without a request of its own", async () => {
  const spy = serve(ALL);
  const error = await withService(
    Effect.gen(function* () {
      const data = yield* AtlasData;
      return yield* Effect.flip(data.strings(locale("xx")));
    }),
  );
  expect(error).toMatchObject({ _tag: "ManifestRequestError", url: "/atlas.json#xx", status: 404 });
  expect(urls(spy)).toEqual(["/atlas.json"]);
});

test("a manifest read twice in sequence is requested once", async () => {
  const spy = serve(ALL);
  await withService(
    Effect.gen(function* () {
      const data = yield* AtlasData;
      yield* data.region(region("fixture-land"));
      yield* data.region(region("fixture-land"));
    }),
  );
  expect(urls(spy)).toEqual(["/atlas.json", MANIFEST_URL]);
});
