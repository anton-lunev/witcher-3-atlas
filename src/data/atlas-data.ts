// The atom modules (`effect/reactivity`) are marked unstable by Effect.
// @effect-diagnostics unstableApiUsage:off
import { Cache, Context, Effect, Exit, Layer, Schedule, Schema } from "effect";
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

export type ManifestError = ManifestRequestError | ManifestDecodeError;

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

const fetchJson = <S extends Schema.ConstraintDecoder<unknown>>(
  url: string,
  schema: S,
): Effect.Effect<S["Type"], ManifestError> =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url);
      if (!response.ok) throw response.status;
      return await response.text();
    },
    catch: (cause) =>
      new ManifestRequestError({ url, status: typeof cause === "number" ? cause : 0 }),
  }).pipe(
    Effect.retry({ times: MANIFEST_RETRIES, schedule: Schedule.spaced(MANIFEST_RETRY_DELAY) }),
    Effect.flatMap((text) =>
      Effect.try({ try: (): unknown => JSON.parse(text), catch: String }).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(schema)),
        Effect.mapError((cause) => new ManifestDecodeError({ url, issue: String(cause) })),
      ),
    ),
  );

const notListed = (id: string) =>
  new ManifestRequestError({ url: `${base}atlas.json#${id}`, status: 404 });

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
      const entry = yield* Effect.cached(fetchJson(`${base}atlas.json`, AtlasEntry));
      // The region and features atoms both need a region's manifest; this keeps
      // it to one request. A failure is not kept, so the next read asks again.
      const manifests = yield* Cache.makeWith((url: string) => fetchJson(url, RegionManifest), {
        capacity: CACHED_MANIFESTS,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? MANIFEST_IDLE : 0),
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

export const entryAtom = atlasRuntime
  .atom(
    Effect.gen(function* () {
      const data = yield* AtlasData;
      return yield* data.entry;
    }),
  )
  .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

export const regionAtom = Atom.family((id: RegionId) =>
  atlasRuntime
    .atom(
      Effect.gen(function* () {
        const data = yield* AtlasData;
        return yield* data.region(id);
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

export const featuresAtom = Atom.family((id: RegionId) =>
  atlasRuntime
    .atom(
      Effect.gen(function* () {
        const data = yield* AtlasData;
        return yield* data.features(id);
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

export const stringsAtom = Atom.family((locale: LocaleTag) =>
  atlasRuntime
    .atom(
      Effect.gen(function* () {
        const data = yield* AtlasData;
        return yield* data.strings(locale);
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

export function failureOf<E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined {
  if (!AsyncResult.isFailure(result)) return undefined;
  const reason = result.cause.reasons[0];
  return reason?._tag === "Fail" ? reason.error : undefined;
}
