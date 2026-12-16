import { Schema } from "effect";
import { memoize } from "effect/Function";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  atlasRuntime,
  bestiaryAtom,
  DEFAULT_LOCALE,
  fetchJson,
  MANIFEST_IDLE,
  searchAtom,
  stringsAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { namedItemText } from "../data/names.ts";
import type { BestiaryFile, SearchFile, StringsFile } from "../data/schema.ts";
import { entryName } from "../monsters/model.ts";
import { slugsUrl } from "./shards.ts";
import { entityKey, type EntityType } from "./site.ts";
import { assignSlugs } from "./slugs.ts";

// Every published entry's slug by type and ID, as the build assigned it (src/seo/slugs.ts).
export const PublishedSlugs = Schema.Struct({
  bestiary: Schema.Record(Schema.String, Schema.String),
  items: Schema.Record(Schema.String, Schema.String),
});
export type PublishedSlugs = typeof PublishedSlugs.Type;

export const publishedSlugsAtom = atlasRuntime
  .atom(fetchJson(slugsUrl(import.meta.env.BASE_URL), PublishedSlugs))
  .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

export interface EntityKeys {
  readonly byId: ReadonlyMap<string, string>;
  readonly byKey: ReadonlyMap<string, string>;
}

const keysOf = (type: EntityType, slugs: Iterable<readonly [string, string]>): EntityKeys => {
  const byId = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const [id, slug] of slugs) {
    const key = entityKey(type, slug);
    byId.set(id, key);
    byKey.set(key, id);
  }
  return { byId, byKey };
};

// Without a published book (a development server) the slugs come from the English names, by the
// rule the build starts from.
export function computedBestiaryKeys(file: BestiaryFile, english: StringsFile): EntityKeys {
  const slugs = assignSlugs(
    file.entries.map((entry) => ({
      id: entry.id,
      name: entryName(entry, english),
      fallback: entry.tag,
    })),
  );
  return keysOf(
    "bestiary",
    Object.entries(slugs).map(([id, record]) => [id, record.slug]),
  );
}

export function computedItemKeys(file: SearchFile, english: StringsFile): EntityKeys {
  const slugs = assignSlugs(
    file.items.map((item) => ({
      id: item.nameStringId,
      name: namedItemText(english, item.nameStringId) ?? "",
    })),
  );
  return keysOf(
    "items",
    Object.entries(slugs).map(([id, record]) => [id, record.slug]),
  );
}

const publishedKeys = memoize((published: PublishedSlugs) => ({
  items: keysOf("items", Object.entries(published.items)),
  bestiary: keysOf("bestiary", Object.entries(published.bestiary)),
}));

// An entity type's keys once known: the published book, else (only once it failed to load) the
// slugs from the English names.
export function useEntityKeys(type: EntityType, enabled: boolean): EntityKeys | undefined {
  const publishedResult = useOptionalDataAtom(enabled, publishedSlugsAtom);
  const published = successOf(publishedResult);
  // A reader that mounts after the failure asks again (useDataAtom); while that request runs, the
  // English names still name the entries others show.
  const fallback = enabled && AsyncResult.isFailure(publishedResult);
  const english = successOf(useOptionalDataAtom(fallback, stringsAtom(DEFAULT_LOCALE)));
  const bestiary = successOf(useOptionalDataAtom(fallback && type === "bestiary", bestiaryAtom));
  const search = successOf(useOptionalDataAtom(fallback && type === "items", searchAtom));
  if (published !== undefined) return publishedKeys(published)[type];
  if (english === undefined) return undefined;
  if (type === "bestiary")
    return bestiary === undefined ? undefined : computedBestiaryKeys(bestiary, english);
  return search === undefined ? undefined : computedItemKeys(search, english);
}
