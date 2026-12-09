import { Cache, Context, Duration, Effect, Exit, Layer, Option, Schedule, Schema } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  AtlasEntry,
  FeaturesFile,
  LocaleTag,
  RegionManifest,
  StringsFile,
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

      return AtlasData.of({ entry, region, features, strings });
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
