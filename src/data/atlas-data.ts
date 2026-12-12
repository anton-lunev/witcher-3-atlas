import { canPrefetch as allowsPrefetch } from "./prefetch.ts";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Cache, Context, Duration, Effect, Exit, Layer, Option, Schedule, Schema } from "effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { use, useEffect, useState } from "react";
import { decodeManifest } from "./manifest.ts";
import {
  AtlasEntry,
  BestiaryFile,
  BestiaryStringsFile,
  CompletionFile,
  CompletionKeysFile,
  ContainersFile,
  FeaturesFile,
  FloorContainers,
  HerbsFile,
  InteriorIndex,
  ItemCatalogFile,
  LegendFile,
  LocaleTag,
  LootFile,
  MerchantsFile,
  MonstersFile,
  PinSymbolsFile,
  QuestIndex,
  RegionManifest,
  SearchFile,
  StringsFile,
  UiElementsFile,
  WorldViewFile,
  type RegionId,
} from "./schema.ts";

export class ManifestRequestError extends Schema.TaggedError<
  ManifestRequestError,
  { readonly brand: unique symbol }
>()("ManifestRequestError", {
  url: Schema.String,
  status: Schema.Finite,
}) {}

export class ManifestDecodeError extends Schema.TaggedError<
  ManifestDecodeError,
  { readonly brand: unique symbol }
>()("ManifestDecodeError", {
  url: Schema.String,
  issue: Schema.String,
}) {}

export class ManifestNotListedError extends Schema.TaggedError<
  ManifestNotListedError,
  { readonly brand: unique symbol }
>()("ManifestNotListedError", {
  url: Schema.String,
  id: Schema.String,
}) {}

export type ManifestError = ManifestRequestError | ManifestDecodeError | ManifestNotListedError;

export interface LoadedRegion {
  readonly manifest: RegionManifest;
  readonly baseUrl: string;
}

export const DEFAULT_LOCALE = Schema.decodeSync(LocaleTag)("en");
// The locale whose strings file names places, quests and items. `applyLocale` writes it once that
// file has loaded, so game text changes with the interface; English when the extract lacks the file.
export const activeLocaleAtom = Atom.make(DEFAULT_LOCALE).pipe(Atom.keepAlive);
export const MANIFEST_RETRIES = 1;
export const MANIFEST_RETRY_DELAY = "300 millis";
export const MANIFEST_IDLE = "5 minutes";

// More than the game has regions. An evicted manifest is requested again.
const CACHED_MANIFESTS = 16;

const base = import.meta.env.BASE_URL;
const entryUrl = `${base}atlas.json`;

export const fetchJson = <S extends Schema.ConstraintDecoder<unknown>>(
  url: string,
  schema: S,
): Effect.Effect<S["Type"], ManifestError> =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw response.status;
      return await response.text();
    },
    catch: (cause) =>
      new ManifestRequestError({ url, status: typeof cause === "number" ? cause : 0 }),
  }).pipe(
    Effect.retry({ times: MANIFEST_RETRIES, schedule: Schedule.spaced(MANIFEST_RETRY_DELAY) }),
    Effect.flatMap((text) =>
      decodeManifest(schema, text).pipe(
        Effect.mapError((issue) => new ManifestDecodeError({ url, issue })),
      ),
    ),
  );

const notListed = (id: string) => new ManifestNotListedError({ url: entryUrl, id });

export class AtlasData extends Context.Service<
  AtlasData,
  {
    readonly entry: Effect.Effect<AtlasEntry, ManifestError>;
    region(id: RegionId): Effect.Effect<LoadedRegion, ManifestError>;
    features(id: RegionId): Effect.Effect<FeaturesFile, ManifestError>;
    strings(locale: LocaleTag): Effect.Effect<StringsFile, ManifestError>;
    // The strings file with the item catalogue's own texts added; just the strings file when the
    // locale lists no item strings.
    catalogStrings(locale: LocaleTag): Effect.Effect<StringsFile, ManifestError>;
    readonly legend: Effect.Effect<LegendFile, ManifestError>;
    // No request: an empty index when the manifest names no interiors file.
    interiors(id: RegionId): Effect.Effect<InteriorIndex, ManifestError>;
    // No request: an empty index when the manifest names no quests file.
    quests(id: RegionId): Effect.Effect<QuestIndex, ManifestError>;
    featuredContainers(id: RegionId): Effect.Effect<ContainersFile | undefined, ManifestError>;
    containers(id: RegionId): Effect.Effect<ContainersFile | undefined, ManifestError>;
    floorContainers(id: RegionId): Effect.Effect<FloorContainers | undefined, ManifestError>;
    herbs(id: RegionId): Effect.Effect<HerbsFile | undefined, ManifestError>;
    merchants(id: RegionId): Effect.Effect<MerchantsFile | undefined, ManifestError>;
    monsters(id: RegionId): Effect.Effect<MonstersFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no bestiary.
    readonly bestiary: Effect.Effect<BestiaryFile | undefined, ManifestError>;
    // The locale's description texts; undefined when the locale lists none.
    bestiaryStrings(
      locale: LocaleTag,
    ): Effect.Effect<BestiaryStringsFile | undefined, ManifestError>;
    readonly loot: Effect.Effect<LootFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no interface elements file.
    readonly uiElements: Effect.Effect<UiElementsFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no pin symbols file.
    readonly pinSymbols: Effect.Effect<PinSymbolsFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no world view file.
    readonly worldView: Effect.Effect<WorldViewFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no search index.
    readonly search: Effect.Effect<SearchFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no completion file.
    readonly completion: Effect.Effect<CompletionFile | undefined, ManifestError>;
    readonly completionKeys: Effect.Effect<CompletionKeysFile | undefined, ManifestError>;
    // No request, and undefined, when the entry names no item catalogue.
    readonly itemCatalog: Effect.Effect<ItemCatalogFile | undefined, ManifestError>;
  }
>()("atlas/data/AtlasData") {
  static readonly layer: Layer.Layer<AtlasData> = Layer.effect(
    AtlasData,
    Effect.gen(function* () {
      // atlas.json is read once per page. A success is kept for the layer's life: the name
      // carries a content hash. A failure is not kept, so the next read asks again.
      const keepLoaded = (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isSuccess(exit) ? Duration.infinity : Duration.zero;
      const entry = yield* Effect.cachedWithTTL(fetchJson(entryUrl, AtlasEntry), keepLoaded);
      // The region and features atoms both need a region's manifest; this keeps
      // it to one request.
      const manifests = yield* Cache.makeWith((url: string) => fetchJson(url, RegionManifest), {
        capacity: CACHED_MANIFESTS,
        timeToLive: keepLoaded,
      });
      // The item views merge the main strings with the item strings; this keeps the main file to one request.
      const stringFiles = yield* Cache.makeWith((url: string) => fetchJson(url, StringsFile), {
        capacity: 2,
        timeToLive: keepLoaded,
      });

      const region = Effect.fn("AtlasData.region")(function* (
        id: RegionId,
      ): Effect.fn.Return<LoadedRegion, ManifestError> {
        const listed = (yield* entry).regions.find((candidate) => candidate.id === id);
        if (listed === undefined) return yield* notListed(id);
        const url = `${base}${listed.manifest}`;
        const manifest = yield* Cache.get(manifests, url);
        return { manifest, baseUrl: url.slice(0, url.lastIndexOf("/") + 1) };
      });

      const features = Effect.fn("AtlasData.features")(function* (
        id: RegionId,
      ): Effect.fn.Return<FeaturesFile, ManifestError> {
        const { manifest, baseUrl } = yield* region(id);
        return yield* fetchJson(`${baseUrl}${manifest.files.features}`, FeaturesFile);
      });

      const strings = Effect.fn("AtlasData.strings")(function* (
        locale: LocaleTag,
      ): Effect.fn.Return<StringsFile, ManifestError> {
        const listed = (yield* entry).locales.find((candidate) => candidate.tag === locale);
        if (listed === undefined) return yield* notListed(locale);
        return yield* Cache.get(stringFiles, `${base}${listed.strings}`);
      });

      const catalogStrings = Effect.fn("AtlasData.catalogStrings")(function* (
        locale: LocaleTag,
      ): Effect.fn.Return<StringsFile, ManifestError> {
        const listed = (yield* entry).locales.find((candidate) => candidate.tag === locale);
        if (listed === undefined) return yield* notListed(locale);
        const file = listed.itemStrings;
        const [main, items] = yield* Effect.all(
          [
            strings(locale),
            file === undefined ? Effect.undefined : fetchJson(`${base}${file}`, StringsFile),
          ],
          { concurrency: "unbounded" },
        );
        return items === undefined
          ? main
          : { ...main, strings: { ...main.strings, ...items.strings } };
      });

      const legend = Effect.gen(function* () {
        return yield* fetchJson(`${base}${(yield* entry).legend}`, LegendFile);
      }).pipe(Effect.withSpan("AtlasData.legend"));

      const interiors = Effect.fn("AtlasData.interiors")(function* (
        id: RegionId,
      ): Effect.fn.Return<InteriorIndex, ManifestError> {
        const { manifest, baseUrl } = yield* region(id);
        const file = manifest.files.interiors;
        if (file === undefined) return { region: id, interiors: [] };
        return yield* fetchJson(`${baseUrl}${file}`, InteriorIndex);
      });

      const quests = Effect.fn("AtlasData.quests")(function* (
        id: RegionId,
      ): Effect.fn.Return<QuestIndex, ManifestError> {
        const { manifest, baseUrl } = yield* region(id);
        const file = manifest.files.quests;
        if (file === undefined) return { region: id, quests: [] };
        return yield* fetchJson(`${baseUrl}${file}`, QuestIndex);
      });

      const regionalFile = <S extends Schema.ConstraintDecoder<unknown>>(
        key: keyof RegionManifest["files"],
        schema: S,
      ) =>
        Effect.fnUntraced(function* (id: RegionId) {
          const { manifest, baseUrl } = yield* region(id);
          const file = manifest.files[key];
          if (file === undefined) return undefined;
          return yield* fetchJson(baseUrl + file, schema);
        });

      const loot = Effect.gen(function* () {
        const file = (yield* entry).loot;
        return file === undefined ? undefined : yield* fetchJson(base + file, LootFile);
      });

      const bestiary = Effect.gen(function* () {
        const file = (yield* entry).bestiary;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, BestiaryFile);
      }).pipe(Effect.withSpan("AtlasData.bestiary"));

      const bestiaryStrings = Effect.fn("AtlasData.bestiaryStrings")(function* (locale: LocaleTag) {
        const listed = (yield* entry).locales.find((candidate) => candidate.tag === locale);
        if (listed === undefined) return yield* notListed(locale);
        const file = listed.bestiaryStrings;
        return file === undefined
          ? undefined
          : yield* fetchJson(`${base}${file}`, BestiaryStringsFile);
      });

      const uiElements = Effect.gen(function* () {
        const file = (yield* entry).uiElements;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, UiElementsFile);
      }).pipe(Effect.withSpan("AtlasData.uiElements"));

      const pinSymbols = Effect.gen(function* () {
        const file = (yield* entry).pinSymbols;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, PinSymbolsFile);
      }).pipe(Effect.withSpan("AtlasData.pinSymbols"));

      const worldView = Effect.gen(function* () {
        const file = (yield* entry).worldView;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, WorldViewFile);
      }).pipe(Effect.withSpan("AtlasData.worldView"));

      const search = Effect.gen(function* () {
        const file = (yield* entry).search;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, SearchFile);
      }).pipe(Effect.withSpan("AtlasData.search"));

      const completion = Effect.gen(function* () {
        const file = (yield* entry).completion;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, CompletionFile);
      }).pipe(Effect.withSpan("AtlasData.completion"));

      const completionKeys = Effect.gen(function* () {
        const file = (yield* entry).completionKeys;
        return file === undefined
          ? undefined
          : yield* fetchJson(`${base}${file}`, CompletionKeysFile);
      }).pipe(Effect.withSpan("AtlasData.completionKeys"));

      const itemCatalog = Effect.gen(function* () {
        const file = (yield* entry).itemCatalog;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, ItemCatalogFile);
      }).pipe(Effect.withSpan("AtlasData.itemCatalog"));

      return AtlasData.of({
        entry,
        region,
        features,
        strings,
        catalogStrings,
        legend,
        interiors,
        quests,
        featuredContainers: regionalFile("featuredContainers", ContainersFile),
        containers: regionalFile("containers", ContainersFile),
        floorContainers: regionalFile("containerFloors", FloorContainers),
        herbs: regionalFile("herbs", HerbsFile),
        merchants: regionalFile("merchants", MerchantsFile),
        monsters: regionalFile("monsters", MonstersFile),
        bestiary,
        bestiaryStrings,
        loot,
        uiElements,
        pinSymbols,
        worldView,
        search,
        completion,
        completionKeys,
        itemCatalog,
      });
    }),
  );
}

export const atlasRuntime = Atom.runtime(AtlasData.layer);

const dataAtom = <A>(read: (data: AtlasData["Service"]) => Effect.Effect<A, ManifestError>) =>
  atlasRuntime
    .atom(
      Effect.gen(function* () {
        return yield* read(yield* AtlasData);
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

export const entryAtom = dataAtom((data) => data.entry);
export const regionAtom = Atom.family((id: RegionId) => dataAtom((data) => data.region(id)));
export const featuresAtom = Atom.family((id: RegionId) => dataAtom((data) => data.features(id)));
export const stringsAtom = Atom.family((locale: LocaleTag) =>
  dataAtom((data) => data.strings(locale)),
);
// Read only by the views that list items without a place: the Items tab and the character panel.
export const catalogStringsAtom = Atom.family((locale: LocaleTag) =>
  dataAtom((data) => data.catalogStrings(locale)),
);
export const itemCatalogAtom = dataAtom((data) => data.itemCatalog);
export const legendAtom = dataAtom((data) => data.legend);
export const interiorsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.interiors(id)));
export const questsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.quests(id)));
// Every region's quest index, for the journal's All regions view; asked for only when shown.
export const allQuestsAtom = atlasRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const read = readManifest(get.registry);
      const { regions } = yield* read(entryAtom);
      return yield* Effect.forEach(regions, ({ id }) => read(questsAtom(id)), {
        concurrency: "unbounded",
      });
    }),
  )
  .pipe(Atom.setIdleTTL(MANIFEST_IDLE));
export const featuredContainersAtom = Atom.family((id: RegionId) =>
  dataAtom((data) => data.featuredContainers(id)),
);
export const containersAtom = Atom.family((id: RegionId) =>
  dataAtom((data) => data.containers(id)),
);
export const floorContainersAtom = Atom.family((id: RegionId) =>
  dataAtom((data) => data.floorContainers(id)),
);
export const herbsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.herbs(id)));
export const merchantsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.merchants(id)));
export const monstersAtom = Atom.family((id: RegionId) => dataAtom((data) => data.monsters(id)));
export const bestiaryAtom = dataAtom((data) => data.bestiary);
export const bestiaryStringsAtom = Atom.family((locale: LocaleTag) =>
  dataAtom((data) => data.bestiaryStrings(locale)),
);
export const lootAtom = dataAtom((data) => data.loot);
export const uiElementsAtom = dataAtom((data) => data.uiElements);
export const pinSymbolsAtom = dataAtom((data) => data.pinSymbols);
export const worldViewAtom = dataAtom((data) => data.worldView);
// Read only once the search field is first used.
export const searchAtom = dataAtom((data) => data.search);
export const completionAtom = dataAtom((data) => data.completion);
// Read only once progress holds a found mark (docs/ui.md section 6.16).
export const completionKeysAtom = dataAtom((data) => data.completionKeys);

// Imports share the map's pending and cached files without keeping the regions mounted.
export const readManifest =
  (registry: AtomRegistry.AtomRegistry) =>
  <A>(atom: Atom.Atom<AsyncResult.AsyncResult<A, ManifestError>>) => {
    if (registry.has(atom) && isSettledFailure(registry.get(atom))) registry.refresh(atom);
    return AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true });
  };

// An effect, not a handler: any link, address or history entry can mount the page.
// A mount refreshes a settled failure. Strict Mode runs the effect twice and starts one retry.
export function useDataAtom<A, E>(
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): AsyncResult.AsyncResult<A, E> {
  const registry = use(RegistryContext);
  const result = useAtomValue(atom);
  useEffect(() => {
    const now = registry.get(atom);
    if (isSettledFailure(now)) registry.refresh(atom);
  }, [registry, atom]);
  return result;
}

// A failure still being asked for is a load in progress. A page shows only a settled one.
export function isSettledFailure(result: AsyncResult.AsyncResult<unknown, unknown>): boolean {
  return AsyncResult.isFailure(result) && !result.waiting;
}

export function failureOf<E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined {
  return Option.getOrUndefined(AsyncResult.error(result));
}

// Undefined while loading and after a failure, including when an earlier success is still stored.
export function successOf<A>(result: AsyncResult.AsyncResult<A, unknown>): A | undefined {
  return AsyncResult.isSuccess(result) ? result.value : undefined;
}

const inactive = Atom.make(AsyncResult.initial());

export function useOptionalDataAtom<A, E>(
  enabled: boolean,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): AsyncResult.AsyncResult<A, E> {
  return useDataAtom(enabled ? atom : inactive);
}

// An idle callback waits at most this long on a busy page, and a browser without one waits this long.
const IDLE_TIMEOUT_MS = 2000;
const IDLE_FALLBACK_MS = 200;

// Loads `atom` at once when `immediate` is true; otherwise, once `canPrefetch` is true (the map
// exists), at the browser's next idle time. Safari has no requestIdleCallback.
export function useDeferredDataAtom<A, E>(
  immediate: boolean,
  canPrefetch: boolean,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): AsyncResult.AsyncResult<A, E> {
  const [prefetched, setPrefetched] = useState<Atom.Atom<unknown>>();
  const active = immediate || prefetched === atom;
  useEffect(() => {
    if (active || !canPrefetch || !allowsPrefetch()) return;
    const load = () => {
      if (allowsPrefetch()) setPrefetched(atom);
    };
    if (typeof requestIdleCallback !== "function") {
      const timer = setTimeout(load, IDLE_FALLBACK_MS);
      return () => clearTimeout(timer);
    }
    const handle = requestIdleCallback(load, { timeout: IDLE_TIMEOUT_MS });
    return () => cancelIdleCallback(handle);
  }, [active, canPrefetch, atom]);
  return useOptionalDataAtom(active, atom);
}
