// No browser or Node import: the prerender, the Worker and the app all read this module.
import { Schema } from "effect";

// URL words from an English game name: "Griffins" → "griffins", "Aerondight" → "aerondight".
export function slugOf(name: string): string {
  return name
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replaceAll(/['’]/gu, "")
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");
}

export const SlugRecord = Schema.Struct({
  slug: Schema.String,
  // Earlier slugs of the same entry, answered with a redirect to `slug` and never given away.
  aliases: Schema.optional(Schema.Array(Schema.String)),
});
export type SlugRecord = typeof SlugRecord.Type;

// Per type, an entry's ID (bestiary GUID, item name string) to its slug: kept from build to build
// so a published URL keeps its entry (SEO plan section 5).
export const SlugBook = Schema.Struct({
  bestiary: Schema.Record(Schema.String, SlugRecord),
  items: Schema.Record(Schema.String, SlugRecord),
});
export type SlugBook = typeof SlugBook.Type;

export const EMPTY_BOOK: SlugBook = { bestiary: {}, items: {} };

export interface Named {
  readonly id: string;
  readonly name: string;
  // Used when the name gives no URL words (blank, or no Latin letters): a bestiary entry's tag.
  readonly fallback?: string;
}

// An entry keeps its slug while its name keeps it; a renamed entry takes its new name's slug and
// keeps the old one as an alias. No slug or alias ever passes to another entry, and a clash adds the
// entry's own ID, so the order in which entries arrive never moves a URL.
export function assignSlugs(
  entries: ReadonlyArray<Named>,
  previous: Readonly<Record<string, SlugRecord>> = {},
): Record<string, SlugRecord> {
  const sorted = entries.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const wanted = (entry: Named) =>
    slugOf(entry.name) || slugOf(entry.fallback ?? "") || slugOf(entry.id) || "entry";
  const owner = new Map<string, string>([["index", ""]]);
  for (const [id, record] of Object.entries(previous))
    for (const slug of [record.slug, ...(record.aliases ?? [])]) owner.set(slug, id);
  const result: Record<string, SlugRecord> = {};
  const pending: Array<Named> = [];
  for (const entry of sorted) {
    const record = previous[entry.id];
    if (record !== undefined && record.slug === wanted(entry)) result[entry.id] = record;
    else pending.push(entry);
  }
  for (const entry of pending) {
    const record = previous[entry.id];
    const base = wanted(entry);
    let slug = base;
    if (owner.has(slug) && owner.get(slug) !== entry.id) slug = `${base}-${slugOf(entry.id)}`;
    while (owner.has(slug) && owner.get(slug) !== entry.id) slug = `${slug}-x`;
    owner.set(slug, entry.id);
    const aliases = [...(record?.aliases ?? []), ...(record === undefined ? [] : [record.slug])]
      .filter((alias) => alias !== slug)
      .toSorted();
    result[entry.id] = aliases.length === 0 ? { slug } : { slug, aliases };
  }
  // Entries gone from the extract keep their slugs reserved.
  for (const [id, record] of Object.entries(previous)) result[id] ??= record;
  return result;
}

// Retired entries still reserve their aliases, but have no redirect target.
export function* aliasesOf(
  records: Readonly<Record<string, SlugRecord>>,
  current: ReadonlyMap<string, string>,
) {
  for (const [id, slug] of current)
    for (const alias of records[id]?.aliases ?? []) yield [alias, slug] as const;
}
