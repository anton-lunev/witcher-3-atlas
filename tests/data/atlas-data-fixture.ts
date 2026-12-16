// The atlas.json, manifest and fetch stub shared by the AtlasData tests, node and browser.
import { Effect, Schema } from "effect";
import { AtlasData } from "../../src/data/atlas-data.ts";
import { LocaleTag, RegionId } from "../../src/data/schema.ts";
import { manifestOf, requestedUrls, serve } from "../serve.ts";

export const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id);
export const locale = (tag: string): LocaleTag => Schema.decodeSync(LocaleTag)(tag);
const MANIFEST_PATH = "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
export const MANIFEST_URL = `/${MANIFEST_PATH}`;
const UI_PATH = "data/ui-elements.eeeeeeeeeeeeeeee.json";
export const UI_URL = `/${UI_PATH}`;

export const ENTRY = {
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
export const MANIFEST = manifestOf("fixture-land", []);
const FEATURES = { region: "fixture-land", features: [] };
const STRINGS = { locale: "en", strings: { "9000000": "Fixture Land" } };

export const ALL = {
  "/atlas.json": ENTRY,
  [MANIFEST_URL]: MANIFEST,
  "/data/regions/fixture-land/features.0000000000000000.json": FEATURES,
  "/data/strings/en.bbbbbbbbbbbbbbbb.json": STRINGS,
};
export const urls = (spy: ReturnType<typeof serve>): Array<string> => requestedUrls(spy).toSorted();
export const serveUi = (body: unknown) =>
  serve({ ...ALL, "/atlas.json": { ...ENTRY, uiElements: UI_PATH }, [UI_URL]: body });
export const withData = <A, E>(read: (data: AtlasData["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* read(yield* AtlasData);
    }).pipe(Effect.provide(AtlasData.layer)),
  );
