import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Cache, Context, Duration, Effect, Exit, Layer, Option, Schedule, Schema } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { use, useEffect } from "react";
import {
  AtlasEntry,
  FeaturesFile,
  InteriorIndex,
  LegendFile,
  LocaleTag,
  PinSymbolsFile,
  QuestIndex,
  RegionManifest,
  StringsFile,
  UiElementsFile,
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

/** The entry manifest at `url` lists no region or locale `id`; no request was made for it. */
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
export const MANIFEST_RETRIES = 1;
export const MANIFEST_RETRY_DELAY = "300 millis";
export const MANIFEST_IDLE = "5 minutes";

// More than the game has regions. An evicted manifest is requested again.
const CACHED_MANIFESTS = 16;

const base = import.meta.env.BASE_URL;
const entryUrl = `${base}atlas.json`;

const fetchJson = <S extends Schema.ConstraintDecoder<unknown>>(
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
      Schema.decodeEffect(Schema.fromJsonString(schema))(text).pipe(
        Effect.mapError((issue) => new ManifestDecodeError({ url, issue: String(issue) })),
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
    readonly legend: Effect.Effect<LegendFile, ManifestError>;
    /** The region's interiors; an empty index, with no request, when its manifest names no file. */
    interiors(id: RegionId): Effect.Effect<InteriorIndex, ManifestError>;
    /** The region's quests; an empty index, with no request, when its manifest names no file. */
    quests(id: RegionId): Effect.Effect<QuestIndex, ManifestError>;
    /** The interface elements file; `undefined`, with no request, when the entry names none. */
    readonly uiElements: Effect.Effect<UiElementsFile | undefined, ManifestError>;
    /** The pin symbols file; `undefined`, with no request, when the entry names none. */
    readonly pinSymbols: Effect.Effect<PinSymbolsFile | undefined, ManifestError>;
  }
>()("atlas/data/AtlasData") {
  static readonly layer: Layer.Layer<AtlasData> = Layer.effect(
    AtlasData,
    Effect.gen(function* () {
      // A loaded file is kept for the layer's life: `atlas.json` is read once per
      // page, and a manifest's name carries a content hash, so it never changes
      // within a build. A failure is not kept, so the next read asks again.
      const keepLoaded = (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isSuccess(exit) ? Duration.infinity : Duration.zero;
      const entry = yield* Effect.cachedWithTTL(fetchJson(entryUrl, AtlasEntry), keepLoaded);
      // The region and features atoms both need a region's manifest; this keeps
      // it to one request.
      const manifests = yield* Cache.makeWith((url: string) => fetchJson(url, RegionManifest), {
        capacity: CACHED_MANIFESTS,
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
        return yield* fetchJson(`${base}${listed.strings}`, StringsFile);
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

      const uiElements = Effect.gen(function* () {
        const file = (yield* entry).uiElements;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, UiElementsFile);
      }).pipe(Effect.withSpan("AtlasData.uiElements"));

      const pinSymbols = Effect.gen(function* () {
        const file = (yield* entry).pinSymbols;
        return file === undefined ? undefined : yield* fetchJson(`${base}${file}`, PinSymbolsFile);
      }).pipe(Effect.withSpan("AtlasData.pinSymbols"));

      return AtlasData.of({
        entry,
        region,
        features,
        strings,
        legend,
        interiors,
        quests,
        uiElements,
        pinSymbols,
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
export const legendAtom = dataAtom((data) => data.legend);
export const interiorsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.interiors(id)));
export const questsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.quests(id)));
export const uiElementsAtom = dataAtom((data) => data.uiElements);
export const pinSymbolsAtom = dataAtom((data) => data.pinSymbols);

/**
 * Reads a data atom like `useAtomValue`, and asks again when the component
 * mounts while the atom holds a failure that is not already being retried.
 *
 * The service keeps no failure, but an atom keeps its last value while it has
 * readers and for `MANIFEST_IDLE` after the last one leaves, so without this a
 * failed load would stay failed until the page is reloaded. A failure that
 * arrives while the component is mounted is shown, not retried: the next mount
 * asks again. The mount is the trigger, whichever link, address or history
 * entry caused it, so no event handler can own it. The Effect reads the
 * registry, not the rendered value, so React's Strict Mode, which runs it
 * twice, starts one retry.
 */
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

/**
 * A failure that is not being asked for again. Only this is a failure a page shows; a failure
 * that is being asked for again is a load in progress.
 */
export function isSettledFailure(result: AsyncResult.AsyncResult<unknown, unknown>): boolean {
  return AsyncResult.isFailure(result) && !result.waiting;
}

export function failureOf<E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined {
  return Option.getOrUndefined(AsyncResult.error(result));
}

/**
 * The loaded value; `undefined` while loading and after a failure. Unlike
 * `AsyncResult.value`, a failure does not return an earlier success.
 */
export function successOf<A>(result: AsyncResult.AsyncResult<A, unknown>): A | undefined {
  return AsyncResult.isSuccess(result) ? result.value : undefined;
}
