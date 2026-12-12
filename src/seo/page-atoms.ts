import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import {
  activeLocaleAtom,
  atlasRuntime,
  fetchJson,
  MANIFEST_IDLE,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { isLocale } from "../i18n/locales.ts";
import { defaultLocale } from "../i18n/settings.ts";
import { HeadShard, PageSeed, SeoPage, pageDataUrl } from "./page-data.ts";
import { headShardUrl } from "./shards.ts";
import { DEFAULT_SITE, localePath, parseEntityPath, type SiteConfig } from "./site.ts";

// What the build published (written into every page, src/seo/page-html.ts); the defaults on a
// development server.
export const siteAtom = Atom.make<SiteConfig>(DEFAULT_SITE).pipe(Atom.keepAlive);

// The page the prerender rendered, handed over through TanStack's dehydration.
export const seedAtom = Atom.make<PageSeed>({}).pipe(Atom.keepAlive);

const hubAtom = Atom.family((url: string) =>
  atlasRuntime.atom(fetchJson(url, SeoPage)).pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

const headShardAtom = Atom.family((url: string) =>
  atlasRuntime.atom(fetchJson(url, HeadShard)).pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

// A page's head and text by its public path: the seeded page, else an entity's from its shard or a
// hub's from its own file, asked for only while `enabled`.
export function usePage(path: string, enabled: boolean): SeoPage | undefined {
  const site = useAtomValue(siteAtom);
  const seed = useAtomValue(seedAtom).page;
  const seeded = seed?.path === path ? seed : undefined;
  const address = parseEntityPath(path, site);
  const want = enabled && seeded === undefined && path !== "";
  const shard = successOf(
    useOptionalDataAtom(
      want && address !== undefined,
      headShardAtom(address === undefined ? "" : headShardUrl(import.meta.env.BASE_URL, address)),
    ),
  );
  const hub = successOf(
    useOptionalDataAtom(
      want && address === undefined,
      hubAtom(pageDataUrl(import.meta.env.BASE_URL, path)),
    ),
  );
  const fromShard =
    address === undefined || shard === undefined || !Object.hasOwn(shard, address.slug)
      ? undefined
      : shard[address.slug];
  const page = seeded ?? (typeof fromShard === "object" ? fromShard : hub);
  return page?.path === path ? page : undefined;
}

export function useGuide(path: string, enabled = true): SeoPage | undefined {
  const page = usePage(path, enabled);
  return page?.body?.kind === "region" ? page : undefined;
}

// A region's guide in the shown language, whatever lies open over its map.
export function useRegionGuide(region: string): SeoPage | undefined {
  const site = useAtomValue(siteAtom);
  const locale = useAtomValue(activeLocaleAtom);
  return useGuide(localePath(isLocale(locale) ? locale : defaultLocale, `/${region}`, site));
}
