import type { LocationRewrite } from "@tanstack/react-router";
import type { Locale } from "../i18n/locales.ts";
import {
  entityKey,
  entityPath,
  parseEntityKey,
  parseEntityPath,
  localePath,
  splitLocale,
  type SiteConfig,
} from "./site.ts";

// Entity → the region behind its entry: from the page the server sent, and from each entry the
// map opens. A path not seen in this session opens over the last region shown.
const mapRegions = new Map<string, string>();
// The view behind each entry this session wrote an address for: reading the address back (the
// router does, after every navigation, and on Back and Forward) keeps the selection under the
// entry. Other links build these addresses too, so only a history entry the app wrote reads it.
const behindEntries = new Map<string, string>();
let lastRegion: string | undefined;
let sharing = false;

// Builds a link to hand out: its address is not a view behind the entry.
export function buildShared<T>(build: () => T): T {
  sharing = true;
  try {
    return build();
  } finally {
    sharing = false;
  }
}

export function rememberEntityRegion(key: string, region: string): void {
  mapRegions.set(key, region);
  behindEntries.delete(key);
}

const REGION_PATH = /^\/([a-z][a-z0-9-]*)$/u;
const NOT_REGIONS: ReadonlySet<string> = new Set(["about", "bestiary", "items", "all", "coverage"]);
const isRegionPath = (path: string): boolean => {
  const id = REGION_PATH.exec(path)?.[1];
  return id !== undefined && !NOT_REGIONS.has(id);
};

// The public URL carries the language and an entity's own path; the routes see neither. The
// language a path names is the page's language (`pathLocale`), whatever the stored preference.
export function siteRewrite(
  site: SiteConfig,
  fallbackRegion: string,
  currentLocale: () => Locale,
  onLocale: (lang: Locale) => void = () => {},
  // Whether the address being read is a history entry the app wrote, not one pushed from outside.
  appWrote: () => boolean = () => false,
): LocationRewrite {
  return {
    input: ({ url }) => {
      const split = splitLocale(url.pathname, site);
      if (split === undefined) return undefined;
      onLocale(split.lang);
      const address = parseEntityPath(url.pathname, site);
      if (address !== undefined) {
        const key = entityKey(address.type, address.slug);
        const behind = appWrote() ? behindEntries.get(key) : undefined;
        if (behind !== undefined) return new URL(behind, url.origin);
        const next = new URL(url.origin);
        next.pathname = `/${mapRegions.get(key) ?? lastRegion ?? fallbackRegion}`;
        next.searchParams.set("entity", key);
        return next;
      }
      const next = new URL(url);
      next.pathname = split.path;
      const region = isRegionPath(split.path) ? split.path.slice(1) : undefined;
      if (region !== undefined) lastRegion = region;
      // A region address with an entry open (an older shared link) keeps its map behind the entry;
      // anywhere else `entity` means nothing.
      const key = next.searchParams.get("entity");
      if (region !== undefined && key !== null && parseEntityKey(key) !== undefined)
        mapRegions.set(key, region);
      else next.searchParams.delete("entity");
      return next;
    },
    output: ({ url }) => {
      const lang = currentLocale();
      const key = url.searchParams.get("entity");
      const entity = key === null ? undefined : parseEntityKey(key);
      const next = new URL(url);
      if (entity !== undefined && isRegionPath(url.pathname)) {
        next.search = "";
        next.pathname = entityPath({ lang, ...entity }, site);
        if (!sharing)
          behindEntries.set(entityKey(entity.type, entity.slug), url.pathname + url.search);
      } else {
        next.pathname = localePath(lang, url.pathname, site);
      }
      return next;
    },
  };
}
