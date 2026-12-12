// No browser or Node import: the Worker, the prerender and the app all read this module.
import { defaultLocale, locales } from "../i18n/settings.ts";
import type { Locale } from "../i18n/locales.ts";

export const ENTITY_TYPES = ["bestiary", "items"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

// What the build publishes and how (SEO plan section 11, owner decisions 1, 6 and 10): hubs are
// always files; an entity type is written ahead as files, written on request by the Worker, or
// not published.
export interface SiteConfig {
  readonly englishPrefix: boolean;
  readonly staticTypes: ReadonlyArray<EntityType>;
  readonly workerTypes: ReadonlyArray<EntityType>;
}

// The map behind an entry with no places of its own, and an entry address opened without one.
export const FALLBACK_REGION = "velen-novigrad";

export const DEFAULT_SITE: SiteConfig = {
  englishPrefix: false,
  staticTypes: ["bestiary"],
  workerTypes: ["items"],
};

const isType = (value: string): value is EntityType => ENTITY_TYPES.some((type) => type === value);

const typeList = (value: string | undefined, fallback: ReadonlyArray<EntityType>) => {
  if (value === undefined) return fallback;
  const types = value
    .split(",")
    .map((each) => each.trim())
    .filter((each) => each !== "");
  const unknown = types.find((type) => !isType(type));
  if (unknown !== undefined) throw new Error(`Unknown entity type "${unknown}"`);
  return types.filter(isType);
};

// The build's choice, from ATLAS_EN_PREFIX, ATLAS_STATIC_TYPES and ATLAS_WORKER_TYPES.
export function siteConfig(env: Readonly<Record<string, string | undefined>>): SiteConfig {
  const site: SiteConfig = {
    englishPrefix: env["ATLAS_EN_PREFIX"] === "1",
    staticTypes: typeList(env["ATLAS_STATIC_TYPES"], DEFAULT_SITE.staticTypes),
    workerTypes: typeList(env["ATLAS_WORKER_TYPES"], DEFAULT_SITE.workerTypes),
  };
  const both = site.staticTypes.filter((type) => site.workerTypes.includes(type));
  if (both.length > 0) throw new Error(`Entity types both static and Worker: ${both.join(", ")}`);
  return site;
}

export const publishedTypes = (site: SiteConfig): ReadonlyArray<EntityType> =>
  ENTITY_TYPES.filter((type) => site.staticTypes.includes(type) || site.workerTypes.includes(type));

// The paths the host must hand to the Worker before its assets: a browser's navigation to a path
// without a file otherwise gets the 404 page straight away (docs/stack.md, Hosting).
export const workerRoutes = (site: SiteConfig, languages: ReadonlyArray<Locale>): Array<string> =>
  languages.flatMap((lang) =>
    site.workerTypes.map((type) => `${localePath(lang, `/${type}`, site)}/*`),
  );

export const isLocaleTag = (value: string): value is Locale =>
  locales.some((lang) => lang === value);

export const localePrefix = (lang: Locale, site: SiteConfig): string =>
  lang === defaultLocale && !site.englishPrefix ? "" : `/${lang}`;

// A public path's language and the path inside it: `/ru/velen-novigrad` → ru, `/velen-novigrad`.
// Undefined for a path no language owns: `/en/…` while English is unprefixed, or an unprefixed
// path once it is not.
export function splitLocale(
  pathname: string,
  site: SiteConfig,
): { readonly lang: Locale; readonly path: string } | undefined {
  const match = /^\/([a-z]{2})(\/.*)?$/u.exec(pathname);
  const tag = match?.[1];
  if (tag !== undefined && isLocaleTag(tag)) {
    if (localePrefix(tag, site) === "") return undefined;
    const path = match?.[2] ?? "/";
    return path.length > 1 && path.endsWith("/") ? undefined : { lang: tag, path };
  }
  return site.englishPrefix ? undefined : { lang: defaultLocale, path: pathname };
}

export const localePath = (lang: Locale, path: string, site: SiteConfig): string => {
  const prefix = localePrefix(lang, site);
  return prefix === "" ? path : path === "/" ? prefix : `${prefix}${path}`;
};

export interface EntityAddress {
  readonly lang: Locale;
  readonly type: EntityType;
  readonly slug: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

// `/bestiary/griffins` or `/ru/bestiary/griffins` (with English unprefixed).
export function parseEntityPath(pathname: string, site: SiteConfig): EntityAddress | undefined {
  const split = splitLocale(pathname, site);
  const [empty, type = "", slug = "", ...rest] = split?.path.split("/") ?? [];
  if (split === undefined || empty !== "" || rest.length > 0) return undefined;
  return isType(type) && SLUG.test(slug) ? { lang: split.lang, type, slug } : undefined;
}

export const entityKey = (type: EntityType, slug: string): string => `${type}/${slug}`;

export function parseEntityKey(key: string): { type: EntityType; slug: string } | undefined {
  const [type = "", slug = "", ...rest] = key.split("/");
  return rest.length === 0 && isType(type) && SLUG.test(slug) ? { type, slug } : undefined;
}

export const entityPath = (address: EntityAddress, site: SiteConfig): string =>
  localePath(address.lang, `/${address.type}/${address.slug}`, site);

// `/bestiary` or `/ru/items`: a type's index, the map with that type's tab open.
export function parseIndexPath(
  pathname: string,
  site: SiteConfig,
): { readonly lang: Locale; readonly type: EntityType } | undefined {
  const split = splitLocale(pathname, site);
  const type = split?.path.slice(1) ?? "";
  return split !== undefined && isType(type) ? { lang: split.lang, type } : undefined;
}
