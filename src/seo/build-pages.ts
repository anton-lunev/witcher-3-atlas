// No browser import: the prerender bundle runs this in Node.
import i18next from "i18next";
import { namedItemText, plainGameText, textOf } from "../data/names.ts";
import type {
  AtlasEntry,
  BestiaryEntry,
  BestiaryFile,
  ItemCatalogFile,
  RegionId,
  SearchFile,
  SearchItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import type { Locale } from "../i18n/locales.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { findSources, itemHome, regionTotals, totalOf } from "../items/sources.ts";
import { entryName } from "../monsters/model.ts";
import type { PageLink, PageSection, SeoPage } from "./page-data.ts";
import {
  entityPath,
  FALLBACK_REGION,
  localePath,
  publishedTypes,
  type SiteConfig,
} from "./site.ts";

export interface SeoInputs {
  readonly origin: string;
  readonly site: SiteConfig;
  readonly entry: AtlasEntry;
  readonly search: SearchFile;
  readonly bestiary: BestiaryFile;
  readonly catalog: ItemCatalogFile;
  // Per locale: the game strings, with the item and bestiary texts laid over them.
  readonly strings: Readonly<Record<Locale, StringsFile>>;
  // The languages whose pages the build publishes, which the alternates name.
  readonly languages: ReadonlyArray<Locale>;
  // Each entry's slug, by bestiary ID and by item name string (src/seo/slugs.ts).
  readonly slugs: {
    readonly bestiary: ReadonlyMap<string, string>;
    readonly items: ReadonlyMap<string, string>;
  };
}

// An editorial budget. Search engines choose the snippet and its length.
const DESCRIPTION_MAX = 158;
const clip = (text: string, max = DESCRIPTION_MAX): string =>
  text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/u, "")}…`;

const name = (strings: StringsFile, id: StringId | undefined): string | undefined => {
  const text = textOf(strings, id);
  return text === undefined ? undefined : plainGameText(text).trim();
};

const sortNames = (names: Iterable<string>, lang: Locale): Array<string> =>
  [...new Set(names)].toSorted((a, b) => a.localeCompare(b, lang));

// The game's names for a region, as a list: "Novigrad and Velen – No Man's Land" (owner decision,
// 2026-12-11).
export function seoRegionName(
  region: AtlasEntry["regions"][number],
  strings: StringsFile,
  lang: Locale,
): string {
  const names = region.nameStringIds.flatMap((id) => name(strings, id) ?? []);
  return names.length === 0
    ? region.id
    : formatList(
        names.map((each) => each.replaceAll(" - ", " – ")),
        lang,
      );
}

const titled = (lang: Locale, part: string): string =>
  i18next.getFixedT(lang)("app.titlePart", { part, rest: i18next.getFixedT(lang)("app.title") });

function alternates(inputs: SeoInputs, path: string) {
  return inputs.languages.map((lang) => ({ lang, path: localePath(lang, path, inputs.site) }));
}

function breadcrumbLd(origin: string, crumbs: ReadonlyArray<PageLink>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, at) => ({
      "@type": "ListItem",
      position: at + 1,
      name: crumb.text,
      item: `${origin}${crumb.href}`,
    })),
  };
}

const GAME = { "@type": "Thing", name: "The Witcher 3: Wild Hunt" };

function webPage(
  inputs: SeoInputs,
  lang: Locale,
  title: string,
  path: string,
  about: Record<string, unknown> = GAME,
) {
  const t = i18next.getFixedT(lang);
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    url: `${inputs.origin}${path}`,
    inLanguage: lang,
    about,
    isPartOf: {
      "@type": "WebSite",
      name: t("app.title"),
      url: `${inputs.origin}${localePath(lang, "/", inputs.site)}`,
    },
  };
}

const homeCrumb = (inputs: SeoInputs, lang: Locale): PageLink => ({
  href: localePath(lang, "/", inputs.site),
  text: i18next.getFixedT(lang)("app.title"),
});

const published = (inputs: SeoInputs, type: "bestiary" | "items"): boolean =>
  publishedTypes(inputs.site).includes(type);

export const monsterHref = (
  inputs: SeoInputs,
  entry: BestiaryEntry,
  lang: Locale,
): string | undefined => {
  const slug = inputs.slugs.bestiary.get(entry.id);
  return slug === undefined || !published(inputs, "bestiary")
    ? undefined
    : entityPath({ lang, type: "bestiary", slug }, inputs.site);
};

export const itemHref = (inputs: SeoInputs, item: SearchItem, lang: Locale): string | undefined => {
  const slug = inputs.slugs.items.get(item.nameStringId);
  return slug === undefined || !published(inputs, "items")
    ? undefined
    : entityPath({ lang, type: "items", slug }, inputs.site);
};

// The map behind an entry without places is the one the app opens first.
const behind = (inputs: SeoInputs, region: string | undefined): string | undefined =>
  region ??
  (inputs.entry.regions.some((each) => each.id === FALLBACK_REGION)
    ? FALLBACK_REGION
    : inputs.entry.regions[0]?.id);

// The region with the most of a thing's places: the map behind its open entry.
const busiest = (counts: ReadonlyArray<{ readonly id: string; readonly count: number }>) =>
  counts.toSorted((a, b) => b.count - a.count)[0]?.id;

export function homePage(inputs: SeoInputs, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const path = localePath(lang, "/", inputs.site);
  const title = titled(lang, t("seo.home.title"));
  return {
    path,
    head: {
      title,
      description: clip(t("seo.home.description")),
      lang,
      alternates: alternates(inputs, "/"),
      jsonLd: [webPage(inputs, lang, title, path)],
    },
  };
}

export function aboutPage(inputs: SeoInputs, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const path = localePath(lang, "/about", inputs.site);
  const title = titled(lang, t("about.heading"));
  return {
    path,
    head: {
      title,
      description: clip(t("seo.about.description")),
      lang,
      alternates: alternates(inputs, "/about"),
      jsonLd: [
        webPage(inputs, lang, title, path),
        breadcrumbLd(inputs.origin, [homeCrumb(inputs, lang), { href: path, text: title }]),
      ],
    },
  };
}

export function regionPage(inputs: SeoInputs, id: RegionId, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const region = inputs.entry.regions.find((each) => each.id === id);
  if (region === undefined) throw new Error(`No region ${id}`);
  const regionTitle = seoRegionName(region, strings, lang);
  const at = inputs.search.regions.indexOf(id);
  const number = (value: number) => formatNumber(value, lang);
  const spots = inputs.search.spots.filter((spot) => spot.region === at);
  const quests = inputs.search.quests.filter((quest) => quest.region === at);
  const monsters = (inputs.search.monsters ?? []).filter((monster) =>
    monster.spawns.some((spawn) => spawn.region === at),
  );
  const path = localePath(lang, `/${id}`, inputs.site);
  const places = spots.flatMap((spot) =>
    spot._tag === "Pin" && (spot.pinType === "RoadSign" || spot.pinType === "Harbor")
      ? (name(strings, spot.name) ?? [])
      : [],
  );
  const counts = {
    places: t("seo.count.places", { count: spots.length, number: number(spots.length) }),
    quests: t("seo.count.quests", { count: quests.length, number: number(quests.length) }),
    monsters: t("seo.count.monsters", { count: monsters.length, number: number(monsters.length) }),
  };
  const monsterLinks: Array<PageLink> = [];
  const monsterNames: Array<string> = [];
  for (const monster of monsters) {
    const entry = inputs.bestiary.entries.find((each) => each.id === monster.entry);
    const text = name(strings, monster.nameStringId);
    if (text === undefined) continue;
    const href = entry === undefined ? undefined : monsterHref(inputs, entry, lang);
    if (href === undefined) monsterNames.push(text);
    else monsterLinks.push({ href, text });
  }
  const heading = t("seo.region.heading", { region: regionTitle });
  const crumbs = [homeCrumb(inputs, lang), { href: path, text: heading }];
  const sections: Array<PageSection> = [
    {
      heading: t("seo.region.places", { region: regionTitle }),
      links: [],
      names: sortNames(places, lang),
    },
    {
      heading: t("seo.region.quests", { region: regionTitle }),
      links: [],
      names: sortNames(
        quests.flatMap((quest) => name(strings, quest.titleStringId) ?? []),
        lang,
      ),
    },
    {
      heading: t("seo.region.monsters", { region: regionTitle }),
      links: monsterLinks.toSorted((a, b) => a.text.localeCompare(b.text, lang)),
      names: sortNames(monsterNames, lang),
    },
  ];
  const title = titled(lang, heading);
  return {
    path,
    head: {
      title,
      description: clip(t("seo.region.description", { region: regionTitle, ...counts })),
      lang,
      alternates: alternates(inputs, `/${id}`),
      jsonLd: [webPage(inputs, lang, title, path), breadcrumbLd(inputs.origin, crumbs)],
    },
    body: {
      kind: "region",
      heading,
      intro: [t("seo.region.intro", { region: regionTitle })],
      facts: [
        { label: t("home.card.places"), value: number(spots.length) },
        { label: t("home.card.quests"), value: number(quests.length) },
        { label: t("monster.legend"), value: number(monsters.length) },
      ],
      sections,
      breadcrumbs: crumbs,
    },
  };
}

export function monsterPage(inputs: SeoInputs, entry: BestiaryEntry, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const title = entryName(entry, strings, t("monster.browse.unnamed"));
  const family =
    entry.family === undefined
      ? undefined
      : name(strings, inputs.bestiary.families[entry.family]?.nameStringId);
  const catalog = new Map(inputs.catalog.items.map((item) => [item.id, item]));
  const weaknesses = entry.weaknesses.flatMap((weakness) =>
    weakness._tag === "Item"
      ? (name(strings, catalog.get(weakness.item)?.nameStringId) ?? [])
      : (name(strings, weakness.labelStringId) ?? []),
  );
  const regions = entry.regions.flatMap((spawn) => {
    const region = inputs.entry.regions.find((each) => each.id === spawn.region);
    return region === undefined
      ? []
      : [{ id: region.id, name: seoRegionName(region, strings, lang), spawns: spawn.spawns }];
  });
  const spawns = regions.reduce((sum, region) => sum + region.spawns, 0);
  const path = monsterHref(inputs, entry, lang);
  if (path === undefined) throw new Error(`Unpublished bestiary entry ${entry.id}`);
  const kind = family ?? t("seo.breadcrumb.bestiary");
  const pageTitle = titled(
    lang,
    spawns === 0
      ? t("seo.monster.noMapTitle", { name: title })
      : t("seo.monster.title", { name: title }),
  );
  const regionList = formatList(
    regions.map((region) => region.name),
    lang,
  );
  const description =
    spawns === 0
      ? t("seo.monster.noMap", { name: title })
      : weaknesses.length === 0
        ? t("seo.monster.descriptionNoWeakness", { name: title, family: kind, regions: regionList })
        : t("seo.monster.description", {
            name: title,
            family: kind,
            regions: regionList,
            weaknesses: formatList(weaknesses, lang),
          });
  const index = localePath(lang, "/bestiary", inputs.site);
  const crumbs = [
    homeCrumb(inputs, lang),
    { href: index, text: t("seo.breadcrumb.bestiary") },
    { href: path, text: title },
  ];
  return {
    path,
    map: behind(
      inputs,
      busiest(regions.map((region) => ({ id: region.id, count: region.spawns }))),
    ),
    head: {
      title: pageTitle,
      description: clip(description),
      lang,
      alternates: inputs.languages.map((each) => ({
        lang: each,
        path: monsterHref(inputs, entry, each) ?? path,
      })),
      image: entry.picture,
      jsonLd: [
        {
          ...webPage(inputs, lang, pageTitle, path, {
            "@type": "Thing",
            name: title,
            ...(family === undefined ? {} : { description: family }),
          }),
          ...(entry.picture === undefined
            ? {}
            : {
                primaryImageOfPage: {
                  "@type": "ImageObject",
                  url: `${inputs.origin}/${entry.picture}`,
                },
              }),
        },
        breadcrumbLd(inputs.origin, crumbs),
      ],
    },
  };
}

export function itemCategory(inputs: SeoInputs, item: SearchItem, lang: Locale): string {
  return (
    name(
      inputs.strings[lang],
      inputs.search.itemLabels?.categories.find((row) => row.category === item.category)
        ?.nameStringId,
    ) ?? ""
  );
}

export function itemPage(inputs: SeoInputs, item: SearchItem, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const number = (value: number) => formatNumber(value, lang);
  const title = namedItemText(strings, item.nameStringId) ?? t("items.unnamed");
  const category = itemCategory(inputs, item, lang);
  const found = findSources(inputs.search, item.nameStringId);
  if (found === undefined) throw new Error(`No search row for ${item.nameStringId}`);
  const home = itemHome(inputs.search, found);
  const path = itemHref(inputs, item, lang);
  if (path === undefined) throw new Error(`Unpublished item ${item.nameStringId}`);
  const level =
    item.level === undefined
      ? undefined
      : item.levelMax === undefined
        ? number(item.level)
        : `${number(item.level)}–${number(item.levelMax)}`;
  const regions = regionTotals(found).flatMap((total) => {
    const id = inputs.search.regions[total.region];
    const region = inputs.entry.regions.find((each) => each.id === id);
    return region === undefined
      ? []
      : [{ name: seoRegionName(region, strings, lang), count: totalOf(total) }];
  });
  const pageTitle = titled(
    lang,
    regions.length === 0
      ? t("seo.item.noMapTitle", { name: title })
      : t("seo.item.title", { name: title }),
  );
  const where = formatList(
    regions.map((region) =>
      t("seo.regionSpawns", {
        region: region.name,
        spawns: t("seo.count.spots", { count: region.count, number: number(region.count) }),
      }),
    ),
    lang,
  );
  const index = localePath(lang, "/items", inputs.site);
  const crumbs = [
    homeCrumb(inputs, lang),
    { href: index, text: t("seo.breadcrumb.items") },
    { href: path, text: title },
  ];
  return {
    path,
    map: behind(inputs, home === undefined ? undefined : inputs.search.regions[home]),
    head: {
      title: pageTitle,
      description: clip(
        where === ""
          ? t("seo.item.noMap", { name: title })
          : category === ""
            ? t("seo.item.descriptionNoCategory", { name: title, where })
            : t("seo.item.description", {
                name: title,
                category,
                level: level === undefined ? "" : t("seo.item.level_part", { level }),
                where,
              }),
      ),
      lang,
      alternates: inputs.languages.map((each) => ({
        lang: each,
        path: itemHref(inputs, item, each) ?? path,
      })),
      image: item.icon,
      jsonLd: [
        webPage(inputs, lang, pageTitle, path, {
          "@type": "Thing",
          name: title,
          description: category,
        }),
        breadcrumbLd(inputs.origin, crumbs),
      ],
    },
  };
}

// A type's index: every published entry, grouped by family or category, linked to its entry.
export function indexPage(inputs: SeoInputs, type: "bestiary" | "items", lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const path = localePath(lang, `/${type}`, inputs.site);
  const groups = new Map<string, Array<PageLink>>();
  const add = (group: string, link: PageLink | undefined) => {
    if (link === undefined) return;
    groups.set(group, [...(groups.get(group) ?? []), link]);
  };
  if (type === "bestiary") {
    for (const entry of inputs.bestiary.entries) {
      const href = monsterHref(inputs, entry, lang);
      const text = entryName(entry, strings, t("monster.browse.unnamed"));
      const family =
        entry.family === undefined
          ? undefined
          : name(strings, inputs.bestiary.families[entry.family]?.nameStringId);
      add(family ?? t("seo.index.other"), href === undefined ? undefined : { href, text });
    }
  } else {
    for (const item of inputs.search.items) {
      const href = itemHref(inputs, item, lang);
      const text = namedItemText(strings, item.nameStringId) ?? t("items.unnamed");
      add(
        itemCategory(inputs, item, lang) || t("seo.index.other"),
        href === undefined ? undefined : { href, text },
      );
    }
  }
  const heading = t(`seo.index.${type}.heading`);
  const crumbs = [homeCrumb(inputs, lang), { href: path, text: heading }];
  const title = titled(lang, heading);
  const count = [...groups.values()].reduce((sum, links) => sum + links.length, 0);
  return {
    path,
    head: {
      title,
      description: clip(
        t(`seo.index.${type}.description`, { count, number: formatNumber(count, lang) }),
      ),
      lang,
      alternates: alternates(inputs, `/${type}`),
      jsonLd: [webPage(inputs, lang, title, path), breadcrumbLd(inputs.origin, crumbs)],
    },
    body: {
      kind: "index",
      heading,
      intro: [t(`seo.index.${type}.intro`)],
      facts: [],
      sections: [...groups]
        .toSorted(([a], [b]) => a.localeCompare(b, lang))
        .map(([group, links]) => ({
          heading: group,
          links: links.toSorted((a, b) => a.text.localeCompare(b.text, lang)),
        })),
      breadcrumbs: crumbs,
    },
  };
}
