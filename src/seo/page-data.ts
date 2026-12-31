// No browser import: the prerender bundle and the browser both read this module.
import { Schema } from "effect";
import { AtlasEntry, StringsFile, WorldViewFile } from "../data/schema.ts";
import { locales } from "../i18n/settings.ts";

const PageLocale = Schema.Literals(locales);

export const PageLink = Schema.Struct({ href: Schema.String, text: Schema.String });
export type PageLink = typeof PageLink.Type;

export const PageSection = Schema.Struct({
  heading: Schema.String,
  text: Schema.optional(Schema.String),
  links: Schema.Array(PageLink),
  // Names without a page of their own yet, listed as text.
  names: Schema.optional(Schema.Array(Schema.String)),
  // Links many pages repeat, as related items: not the page's own words (tools/thin-pages.ts).
  repeated: Schema.optional(Schema.Literal(true)),
});
export type PageSection = typeof PageSection.Type;

export const PageHead = Schema.Struct({
  title: Schema.String,
  description: Schema.String,
  lang: PageLocale,
  alternates: Schema.Array(Schema.Struct({ lang: PageLocale, path: Schema.String })),
  image: Schema.optional(Schema.String),
  // Given for a share image made for the page, which gets the large card.
  imageSize: Schema.optional(Schema.Struct({ width: Schema.Int, height: Schema.Int })),
  // Too little of its own to index (tools/thin-pages.ts): kept for readers, out of the sitemap.
  noindex: Schema.optional(Schema.Literal(true)),
  jsonLd: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
});
export type PageHead = typeof PageHead.Type;

// Results cut a title near 60 characters: past that the site's name only pushes out the page's own
// words, so a longer title drops it (tools/validate-seo.ts checks it).
export const TITLE_MAX = 60;

// The hubs' share images, written by tools/share-images.ts: the size the large card asks for.
export const SHARE_IMAGE = { width: 1200, height: 630 } as const;
export const WORLD_SHARE = "world";
export const shareImage = (key: string) => ({ image: `og/${key}.png`, imageSize: SHARE_IMAGE });

export const PageBody = Schema.Struct({
  kind: Schema.Literals(["home", "region", "index", "entry"]),
  heading: Schema.String,
  intro: Schema.Array(Schema.String),
  facts: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
  sections: Schema.Array(PageSection),
  breadcrumbs: Schema.Array(PageLink),
});
export type PageBody = typeof PageBody.Type;

// A page's head, and the text a hub renders from it. An entity's text is the map's own entry dialog;
// its body is the trail and the links the dialog shows under the entry.
export const SeoPage = Schema.Struct({
  path: Schema.String,
  head: PageHead,
  body: Schema.optional(PageBody),
  // The region whose map lies behind an entity's open entry.
  map: Schema.optional(Schema.String),
});
export type SeoPage = typeof SeoPage.Type;

// What the Worker and the static pages need per entry: its head, the region behind it, and the
// entry dialog's markup, which the app's own dialog replaces once it renders.
export const EntryRecord = Schema.Struct({
  page: SeoPage,
  entry: Schema.String,
});
export type EntryRecord = typeof EntryRecord.Type;

// One shard of an entity type in one language, by slug (src/seo/shards.ts). An alias names the
// slug it redirects to.
export const HeadShard = Schema.Record(Schema.String, Schema.Union([SeoPage, Schema.String]));
export type HeadShard = typeof HeadShard.Type;
export const EntryShard = Schema.Record(Schema.String, Schema.Union([EntryRecord, Schema.String]));
export type EntryShard = typeof EntryShard.Type;

// What the world view's first render reads before the app's own files load: the entry, the world
// view file and only the strings it names.
export const HomeSeed = Schema.Struct({
  entry: AtlasEntry,
  world: Schema.optional(WorldViewFile),
  strings: StringsFile,
});
export type HomeSeed = typeof HomeSeed.Type;

// Handed from the prerender to the browser's first render through TanStack's dehydration.
export const PageSeed = Schema.Struct({
  page: Schema.optional(SeoPage),
  // The map to prepare while the region or entry route loads.
  region: Schema.optional(Schema.String),
  // The region picker's label before the strings file loads.
  regionName: Schema.optional(Schema.String),
  // Data a hub's first render reads before the app's own files load.
  home: Schema.optional(HomeSeed),
  build: Schema.optional(Schema.String),
});
export type PageSeed = typeof PageSeed.Type;

// Where a hub's data is published next to its HTML, for a hub opened inside the app.
export const pageDataUrl = (base: string, path: string): string =>
  `${base}pages${path === "/" ? "/index" : path}.json`;
