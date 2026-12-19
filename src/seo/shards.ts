// No browser or Node import: the Worker, the prerender and the app all read this module.
import type { Locale } from "../i18n/locales.ts";
import type { EntityAddress, EntityType } from "./site.ts";

// More shards reduce parse time but spend more of the static file budget (SEO plan section 10).
export const SHARDS = { bestiary: 8, items: 192 } as const satisfies Record<EntityType, number>;

// FNV-1a: the same shard in Node, the Worker and the browser.
export function shardOf(slug: string, type: EntityType): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < slug.length; at++) {
    hash ^= slug.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % SHARDS[type];
}

// Heads, small: the app reads them to retitle the page when an entry opens inside it.
export const headShardUrl = (base: string, address: EntityAddress): string =>
  `${base}pages/${address.lang}/${address.type}/${shardOf(address.slug, address.type)}.json`;

// An item dialog can dwarf its head. Isolate it so unrelated items never add Worker CPU.
export const entryShardUrl = (base: string, address: EntityAddress): string =>
  `${base}pages/${address.lang}/${address.type}/${address.type === "items" ? "item-" + address.slug : shardOf(address.slug, address.type)}.entries.json`;

// One language's frames: the app's prerendered chrome behind an open entry, per region.
export const framesUrl = (base: string, lang: Locale): string => `${base}pages/${lang}/frames.json`;

// Every published entry's slug, by type and ID, for the app's links to entries.
export const slugsUrl = (base: string): string => `${base}pages/slugs.json`;

// The build's id, origin and publication level: the Worker's first read.
export const siteUrl = (base: string): string => `${base}pages/site.json`;
