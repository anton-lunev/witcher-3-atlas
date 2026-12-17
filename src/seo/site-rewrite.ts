import { defaultStringifySearch, type LocationRewrite } from "@tanstack/react-router";
import type { Locale } from "../i18n/locales.ts";
import type { EntryView } from "../state/url.ts";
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
let lastRegion: string | undefined;

export function rememberEntityRegion(key: string, region: string): void {
  mapRegions.set(key, region);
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
  entryView: () => EntryView | undefined = () => undefined,
): LocationRewrite {
  return {
    input: ({ url }) => {
      const split = splitLocale(url.pathname, site);
      if (split === undefined) return undefined;
      onLocale(split.lang);
      const address = parseEntityPath(url.pathname, site);
      if (address !== undefined) {
        const key = entityKey(address.type, address.slug);
        const next = new URL(url.origin);
        const view = entryView();
        if (view?.session === performance.timeOrigin && view.search.entity === key) {
          next.pathname = `/${view.region}`;
          next.search = defaultStringifySearch(view.search);
          return next;
        }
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
      } else {
        next.pathname = localePath(lang, url.pathname, site);
      }
      return next;
    },
  };
}
