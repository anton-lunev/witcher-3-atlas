// No browser import: the prerender bundle runs this in Node.
import i18next, { type TFunction } from "i18next";
import { namedItemText, plainGameText, textOf } from "../data/names.ts";
import type {
  AtlasEntry,
  BestiaryEntry,
  BestiaryFile,
  ItemCatalogFile,
  LegendFile,
  LootFile,
  RegionId,
  SearchFile,
  SearchItem,
  SearchSpot,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import type { Locale } from "../i18n/locales.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import {
  findSources,
  itemHome,
  regionTotals,
  spotName,
  totalOf,
  type ItemSources,
  type SourceHow,
} from "../items/sources.ts";
import { itemParam } from "../state/url.ts";
import { dropsOf, entryName } from "../monsters/model.ts";
import { lootIndex } from "../data/loot-contents.ts";
import {
  shareImage,
  TITLE_MAX,
  WORLD_SHARE,
  type PageBody,
  type PageLink,
  type PageSection,
  type SeoPage,
} from "./page-data.ts";
import {
  entityPath,
  FALLBACK_REGION,
  localePath,
  publishedTypes,
  type EntityAddress,
  type EntityType,
  type SiteConfig,
} from "./site.ts";

export interface SeoInputs {
  readonly origin: string;
  readonly site: SiteConfig;
  readonly entry: AtlasEntry;
  readonly search: SearchFile;
  readonly bestiary: BestiaryFile;
  readonly catalog: ItemCatalogFile;
  readonly loot: LootFile | undefined;
  readonly legend: LegendFile;
  // Per locale: the game strings, with the item and bestiary texts laid over them.
  readonly strings: Readonly<Record<Locale, StringsFile>>;
  // The languages whose pages the build publishes, which the alternates name.
  readonly languages: ReadonlyArray<Locale>;
  // Each entry's slug, by bestiary ID and by item name string (src/seo/slugs.ts).
  readonly slugs: Readonly<Record<EntityType, ReadonlyMap<string, string>>>;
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

// The names people search for (SEO plan, owner decision 3, 2026-12-18): "Velen and Novigrad",
// not the game's "Novigrad and Velen – No Man's Land", which the map itself keeps. Literal keys, so
// the translation checks see each one used.
function searchName(t: TFunction, id: string): string | undefined {
  switch (id) {
    case "velen-novigrad":
      return t("seo.regionName.velen-novigrad");
    case "skellige":
      return t("seo.regionName.skellige");
    case "toussaint":
      return t("seo.regionName.toussaint");
    case "white-orchard":
      return t("seo.regionName.white-orchard");
    case "kaer-morhen":
      return t("seo.regionName.kaer-morhen");
    case "island-of-mist":
      return t("seo.regionName.island-of-mist");
    case "spiral":
      return t("seo.regionName.spiral");
    case "vizima":
      return t("seo.regionName.vizima");
    default:
      return undefined;
  }
}

// A region a later build adds has no search name yet: the game's names, as a list.
function seoRegionName(
  region: AtlasEntry["regions"][number],
  strings: StringsFile,
  lang: Locale,
): string {
  const short = searchName(i18next.getFixedT(lang), region.id);
  if (short !== undefined) return short;
  const names = region.nameStringIds.flatMap((id) => name(strings, id) ?? []);
  return names.length === 0
    ? region.id
    : formatList(
        names.map((each) => each.replaceAll(" - ", " – ")),
        lang,
      );
}

function titled(lang: Locale, part: string): string {
  const t = i18next.getFixedT(lang);
  const title = t("app.titlePart", { part, rest: t("app.title") });
  return title.length <= TITLE_MAX ? title : part;
}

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

function publishedAddress(
  inputs: SeoInputs,
  lang: Locale,
  type: EntityType,
  id: string,
): EntityAddress | undefined {
  const slug = inputs.slugs[type].get(id);
  if (slug === undefined || !publishedTypes(inputs.site).includes(type)) return undefined;
  return { lang, type, slug };
}

function monsterFamily(inputs: SeoInputs, entry: BestiaryEntry, lang: Locale) {
  if (entry.family === undefined) return undefined;
  return name(inputs.strings[lang], inputs.bestiary.families[entry.family]?.nameStringId);
}

// The map behind an entry without places is the one the app opens first.
const behind = (inputs: SeoInputs, region: string | undefined): string | undefined =>
  region ??
  (inputs.entry.regions.some((each) => each.id === FALLBACK_REGION)
    ? FALLBACK_REGION
    : inputs.entry.regions[0]?.id);

// A region's hub shows its own map; the others the world map, or the first region without one.
function shareOf(inputs: SeoInputs, route: string) {
  const { regions, worldView } = inputs.entry;
  const region =
    regions.find((each) => `/${each.id}` === route) ??
    (worldView === undefined ? regions[0] : undefined);
  return shareImage(region?.id ?? WORLD_SHARE);
}

function hubPage(
  inputs: SeoInputs,
  lang: Locale,
  route: string,
  heading: string,
  description: string,
  body?: Omit<PageBody, "breadcrumbs">,
  title = titled(lang, heading),
): SeoPage {
  const path = localePath(lang, route, inputs.site);
  const breadcrumbs = [homeCrumb(inputs, lang), { href: path, text: body?.heading ?? title }];
  const jsonLd: Array<Record<string, unknown>> = [webPage(inputs, lang, title, path)];
  if (route !== "/") jsonLd.push(breadcrumbLd(inputs.origin, breadcrumbs));
  return {
    path,
    head: {
      title,
      description: clip(description),
      lang,
      alternates: alternates(inputs, route),
      ...shareOf(inputs, route),
      jsonLd,
    },
    ...(body === undefined ? {} : { body: { ...body, breadcrumbs } }),
  };
}

// The atlas's own words for a region, where it has them; a region a later build adds has none.
// Literal keys, so the translation checks see each one used.
function regionAbout(t: TFunction, id: string): string | undefined {
  switch (id) {
    case "velen-novigrad":
      return t("seo.home.regionAbout.velen-novigrad");
    case "skellige":
      return t("seo.home.regionAbout.skellige");
    case "toussaint":
      return t("seo.home.regionAbout.toussaint");
    case "white-orchard":
      return t("seo.home.regionAbout.white-orchard");
    case "kaer-morhen":
      return t("seo.home.regionAbout.kaer-morhen");
    case "island-of-mist":
      return t("seo.home.regionAbout.island-of-mist");
    case "spiral":
      return t("seo.home.regionAbout.spiral");
    case "vizima":
      return t("seo.home.regionAbout.vizima");
    default:
      return undefined;
  }
}

function regionCounts(inputs: SeoInputs, id: RegionId) {
  const at = inputs.search.regions.indexOf(id);
  return {
    spots: inputs.search.spots.filter((spot) => spot.region === at),
    quests: inputs.search.quests.filter((quest) => quest.region === at),
    monsters: (inputs.search.monsters ?? []).filter((monster) =>
      monster.spawns.some((spawn) => spawn.region === at),
    ),
  };
}

function countTexts(lang: Locale, counts: { places: number; quests: number; monsters: number }) {
  const t = i18next.getFixedT(lang);
  const number = (value: number) => formatNumber(value, lang);
  return {
    places: t("seo.count.places", { count: counts.places, number: number(counts.places) }),
    quests: t("seo.count.quests", { count: counts.quests, number: number(counts.quests) }),
    monsters: t("seo.count.monsters", { count: counts.monsters, number: number(counts.monsters) }),
  };
}

export function homePage(inputs: SeoInputs, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const number = (value: number) => formatNumber(value, lang);
  const path = localePath(lang, "/", inputs.site);
  const title = t("seo.home.title");
  // The largest maps first, as a reader looks for them.
  const regions = inputs.entry.regions
    .map((region) => ({ region, ...regionCounts(inputs, region.id) }))
    .toSorted((a, b) => b.spots.length - a.spots.length)
    .map(({ region, spots, quests, monsters }) => {
      const name = seoRegionName(region, strings, lang);
      const counts = countTexts(lang, {
        places: spots.length,
        quests: quests.length,
        monsters: monsters.length,
      });
      const about = regionAbout(t, region.id);
      return {
        heading: name,
        text: [about, t("seo.home.regionCounts", counts)]
          .filter((each) => each !== undefined)
          .join(" "),
        links: [
          {
            href: localePath(lang, `/${region.id}`, inputs.site),
            text: t("seo.region.heading", { region: name }),
          },
        ],
      };
    });
  const published = publishedTypes(inputs.site);
  const totals = {
    regions: t("seo.count.regions", {
      count: inputs.entry.regions.length,
      number: number(inputs.entry.regions.length),
    }),
    places: t("seo.count.places", {
      count: inputs.search.spots.length,
      number: number(inputs.search.spots.length),
    }),
    quests: t("seo.count.quests", {
      count: inputs.search.quests.length,
      number: number(inputs.search.quests.length),
    }),
    entries: t("seo.count.entries", {
      count: inputs.bestiary.entries.length,
      number: number(inputs.bestiary.entries.length),
    }),
    items: t("seo.count.items", {
      count: inputs.search.items.length,
      number: number(inputs.search.items.length),
    }),
  };
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: t("app.title"),
    alternateName: t("seo.home.heading"),
    url: `${inputs.origin}${path}`,
    inLanguage: lang,
  };
  return {
    path,
    head: {
      title,
      description: clip(t("seo.home.description")),
      lang,
      alternates: alternates(inputs, "/"),
      ...shareOf(inputs, "/"),
      jsonLd: [website, webPage(inputs, lang, title, path)],
    },
    body: {
      kind: "home",
      heading: t("seo.home.heading"),
      intro: [t("seo.home.intro"), t("seo.home.totals", totals)],
      facts: [],
      sections: [
        ...regions,
        { heading: t("seo.home.explore.heading"), text: t("seo.home.explore.text"), links: [] },
        {
          heading: t("seo.home.entries.heading"),
          text: t("seo.home.entries.text"),
          links: published.map((type) => ({
            href: localePath(lang, `/${type}`, inputs.site),
            text: t(`seo.index.${type}.heading`),
          })),
        },
        { heading: t("seo.home.save.heading"), text: t("seo.home.save.text"), links: [] },
        {
          heading: t("seo.home.data.heading"),
          text: t("seo.home.data.text", { build: inputs.entry.gameBuild }),
          links: [{ href: localePath(lang, "/about", inputs.site), text: t("seo.home.data.link") }],
        },
      ],
      // The home page heads the trail; it has none of its own.
      breadcrumbs: [],
    },
  };
}

export function aboutPage(inputs: SeoInputs, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  return hubPage(inputs, lang, "/about", t("about.heading"), t("seo.about.description"));
}

export function regionPage(inputs: SeoInputs, id: RegionId, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const region = inputs.entry.regions.find((each) => each.id === id);
  if (region === undefined) throw new Error(`No region ${id}`);
  const regionTitle = seoRegionName(region, strings, lang);
  const number = (value: number) => formatNumber(value, lang);
  const { spots, quests, monsters } = regionCounts(inputs, id);
  const places = spots.flatMap((spot) =>
    spot._tag === "Pin" && (spot.pinType === "RoadSign" || spot.pinType === "Harbor")
      ? (name(strings, spot.name) ?? [])
      : [],
  );
  const counts = countTexts(lang, {
    places: spots.length,
    quests: quests.length,
    monsters: monsters.length,
  });
  const monsterLinks: Array<PageLink> = [];
  const monsterNames: Array<string> = [];
  for (const monster of monsters) {
    const entry = inputs.bestiary.entries.find((each) => each.id === monster.entry);
    const text = name(strings, monster.nameStringId);
    if (text === undefined) continue;
    const address = entry && publishedAddress(inputs, lang, "bestiary", entry.id);
    if (address === undefined) monsterNames.push(text);
    else monsterLinks.push({ href: entityPath(address, inputs.site), text });
  }
  const heading = t("seo.region.heading", { region: regionTitle });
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
    ...section(t("seo.region.items", { region: regionTitle }), notableItems(inputs, id, lang)),
    ...section(
      t("seo.region.others"),
      inputs.entry.regions.flatMap((other) =>
        other.id === id ? [] : (regionLink(inputs, lang, other.id) ?? []),
      ),
    ),
  ];
  return hubPage(
    inputs,
    lang,
    `/${id}`,
    heading,
    t("seo.region.description", { region: regionTitle, ...counts }),
    {
      kind: "region",
      heading,
      intro: [t("seo.region.intro", { region: regionTitle })],
      facts: [
        { label: t("home.card.places"), value: number(spots.length) },
        { label: t("home.card.quests"), value: number(quests.length) },
        { label: t("monster.legend"), value: number(monsters.length) },
      ],
      sections,
    },
    t("seo.region.title", { region: regionTitle }),
  );
}

// Relics, witcher gear and set pieces whose sources lie mostly in the region: each listed under one
// region, so the region pages share the item pages between them without listing every potion.
const NOTABLE_QUALITY = 4;
function notableItems(inputs: SeoInputs, id: RegionId, lang: Locale): Array<PageLink> {
  const at = inputs.search.regions.indexOf(id);
  return byText(
    inputs.search.items.flatMap((item) => {
      if ((item.quality ?? 0) < NOTABLE_QUALITY && item.setTag === undefined) return [];
      const found = findSources(inputs.search, item.nameStringId);
      if (found === undefined || itemHome(inputs.search, found) !== at) return [];
      return itemLink(inputs, lang, item.nameStringId) ?? [];
    }),
    lang,
  );
}

interface EntryDetails {
  readonly name: string;
  readonly group: string | undefined;
  readonly title: string;
  readonly description: string;
  readonly region: string | undefined;
  readonly image: string | undefined;
  // What the entry links to: its regions and the entries the data relates to it.
  readonly sections: ReadonlyArray<PageSection>;
  // Shown above them: the summary the description gives, where the dialog has none of its own.
  readonly intro?: ReadonlyArray<string>;
}

const byText = (links: ReadonlyArray<PageLink>, lang: Locale): Array<PageLink> =>
  [...new Map(links.map((link) => [link.href, link])).values()].toSorted((a, b) =>
    a.text.localeCompare(b.text, lang),
  );

// A section only when it names something.
const section = (
  heading: string,
  links: ReadonlyArray<PageLink>,
  names: ReadonlyArray<string> = [],
): Array<PageSection> =>
  links.length === 0 && names.length === 0 ? [] : [{ heading, links, names: [...names] }];

const regionLink = (inputs: SeoInputs, lang: Locale, id: string): PageLink | undefined => {
  const region = inputs.entry.regions.find((each) => each.id === id);
  return region === undefined
    ? undefined
    : {
        href: localePath(lang, `/${region.id}`, inputs.site),
        text: seoRegionName(region, inputs.strings[lang], lang),
      };
};

function entityLink(
  inputs: SeoInputs,
  lang: Locale,
  type: EntityType,
  id: string,
  text: string | undefined,
): PageLink | undefined {
  const address = publishedAddress(inputs, lang, type, id);
  return address === undefined || text === undefined
    ? undefined
    : { href: entityPath(address, inputs.site), text };
}

const itemLink = (inputs: SeoInputs, lang: Locale, nameStringId: StringId | undefined) =>
  nameStringId === undefined
    ? undefined
    : entityLink(
        inputs,
        lang,
        "items",
        nameStringId,
        namedItemText(inputs.strings[lang], nameStringId),
      );

const monsterLink = (inputs: SeoInputs, lang: Locale, entry: BestiaryEntry) =>
  entityLink(
    inputs,
    lang,
    "bestiary",
    entry.id,
    entryName(entry, inputs.strings[lang], i18next.getFixedT(lang)("monster.browse.unnamed")),
  );

// Each bestiary entry's drops, by the dropped item's name: what an item page names as "dropped by".
// Once per build's inputs: every item page reads it.
const dropsCache = new WeakMap<SeoInputs, ReadonlyMap<BestiaryEntry, ReadonlyArray<StringId>>>();
const dropsByEntry = (inputs: SeoInputs): ReadonlyMap<BestiaryEntry, ReadonlyArray<StringId>> => {
  const cached = dropsCache.get(inputs);
  if (cached !== undefined) return cached;
  const drops = readDrops(inputs);
  dropsCache.set(inputs, drops);
  return drops;
};

function readDrops(inputs: SeoInputs): ReadonlyMap<BestiaryEntry, ReadonlyArray<StringId>> {
  const { items, tables } = lootIndex(inputs.loot);
  const catalog = new Map(inputs.catalog.items.map((item) => [item.id, item]));
  return new Map(
    inputs.bestiary.entries.map((entry) => {
      const { guaranteed, possible, pools } = dropsOf(entry.drops, tables, entry.uncertainDrops);
      const names = [...guaranteed, ...pools.flatMap((pool) => pool.entries), ...possible].flatMap(
        ({ item }) => items.get(item)?.nameStringId ?? catalog.get(item)?.nameStringId ?? [],
      );
      return [entry, [...new Set(names)]];
    }),
  );
}

function entityPage(inputs: SeoInputs, address: EntityAddress, details: EntryDetails): SeoPage {
  const { lang, type } = address;
  const { title, description, group, image, sections } = details;
  const path = entityPath(address, inputs.site);
  const t = i18next.getFixedT(lang);
  const crumbs = [
    homeCrumb(inputs, lang),
    { href: localePath(lang, `/${type}`, inputs.site), text: t(`seo.breadcrumb.${type}`) },
    { href: path, text: details.name },
  ];
  const page = webPage(inputs, lang, title, path, {
    "@type": "Thing",
    name: details.name,
    ...(group === undefined ? {} : { description: group }),
  });
  // Item icons are social previews. Only bestiary pictures illustrate the page itself.
  const primaryImageOfPage =
    type === "bestiary" && image !== undefined
      ? { "@type": "ImageObject", url: `${inputs.origin}/${image}` }
      : undefined;
  return {
    path,
    map: behind(inputs, details.region),
    head: {
      title,
      description: clip(description),
      lang,
      alternates: inputs.languages.map((lang) => ({
        lang,
        path: entityPath({ ...address, lang }, inputs.site),
      })),
      image,
      jsonLd: [
        primaryImageOfPage === undefined ? page : { ...page, primaryImageOfPage },
        breadcrumbLd(inputs.origin, crumbs),
      ],
    },
    // Shown under the entry in its dialog: the visible trail the BreadcrumbList describes, and links.
    body: {
      kind: "entry",
      heading: t("seo.entry.more", { name: details.name }),
      intro: [...(details.intro ?? [])],
      facts: [],
      sections,
      breadcrumbs: crumbs,
    },
  };
}

export function monsterPage(inputs: SeoInputs, entry: BestiaryEntry, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const title = entryName(entry, strings, t("monster.browse.unnamed"));
  const family = monsterFamily(inputs, entry, lang);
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
  const address = publishedAddress(inputs, lang, "bestiary", entry.id);
  if (address === undefined) throw new Error(`Unpublished bestiary entry ${entry.id}`);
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
  function description(): string {
    if (spawns === 0) return t("seo.monster.noMap", { name: title });
    const facts = {
      name: title,
      family: family ?? t("seo.breadcrumb.bestiary"),
      regions: regionList,
    };
    if (weaknesses.length === 0) return t("seo.monster.descriptionNoWeakness", facts);
    return t("seo.monster.description", { ...facts, weaknesses: formatList(weaknesses, lang) });
  }
  // Only what has a page: the entry above names the rest.
  const weakLinks = entry.weaknesses.flatMap((weakness) =>
    weakness._tag === "Item"
      ? (itemLink(inputs, lang, catalog.get(weakness.item)?.nameStringId) ?? [])
      : [],
  );
  const drops = (dropsByEntry(inputs).get(entry) ?? []).flatMap(
    (drop) => itemLink(inputs, lang, drop) ?? [],
  );
  const kin = inputs.bestiary.entries.flatMap((other) =>
    other !== entry && entry.family !== undefined && other.family === entry.family
      ? (monsterLink(inputs, lang, other) ?? [])
      : [],
  );
  return entityPage(inputs, address, {
    name: title,
    group: family,
    title: pageTitle,
    description: description(),
    region: regions.toSorted((a, b) => b.spawns - a.spawns)[0]?.id,
    image: entry.picture,
    sections: [
      ...section(
        t("seo.entry.regions"),
        regions.flatMap((region) => regionLink(inputs, lang, region.id) ?? []),
      ),
      ...section(t("seo.entry.weakTo"), weakLinks),
      ...section(t("seo.entry.drops"), byText(drops, lang)),
      ...section(
        family === undefined ? t("seo.entry.kinNoFamily") : t("seo.entry.kin", { family }),
        byText(kin, lang),
      ),
    ],
  });
}

function itemCategory(inputs: SeoInputs, item: SearchItem, lang: Locale): string {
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
  const address = publishedAddress(inputs, lang, "items", item.nameStringId);
  if (address === undefined) throw new Error(`Unpublished item ${item.nameStringId}`);
  const regions = regionTotals(found).flatMap((total) => {
    const id = inputs.search.regions[total.region];
    const region = inputs.entry.regions.find((each) => each.id === id);
    return region === undefined
      ? []
      : [{ id: region.id, name: seoRegionName(region, strings, lang), count: totalOf(total) }];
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
  function levelPart(): string {
    if (item.level === undefined) return "";
    const from = number(item.level);
    const level = item.levelMax === undefined ? from : `${from}–${number(item.levelMax)}`;
    return t("seo.item.level_part", { level });
  }
  function description(): string {
    if (where === "") return t("seo.item.noMap", { name: title });
    if (category === "") return t("seo.item.descriptionNoCategory", { name: title, where });
    return t("seo.item.description", {
      name: title,
      category,
      level: levelPart(),
      where,
    });
  }
  const at = inputs.search.items.indexOf(item);
  const craftedBy = found.crafted.flatMap(
    (index) => itemLink(inputs, lang, inputs.search.items[index]?.nameStringId) ?? [],
  );
  const crafts = inputs.search.items.flatMap((other) =>
    other.crafted?.includes(at) === true ? (itemLink(inputs, lang, other.nameStringId) ?? []) : [],
  );
  const droppedBy = [...dropsByEntry(inputs)].flatMap(([entry, drops]) =>
    drops.includes(item.nameStringId) ? (monsterLink(inputs, lang, entry) ?? []) : [],
  );
  return entityPage(inputs, address, {
    name: title,
    group: category,
    title: pageTitle,
    description: description(),
    region: home === undefined ? undefined : inputs.search.regions[home],
    image: item.icon,
    intro: [description()],
    sections: [
      ...placeSections(inputs, found, lang),
      ...section(
        t("seo.entry.regions"),
        regions.flatMap((region) => regionLink(inputs, lang, region.id) ?? []),
      ),
      ...section(t("seo.entry.craftedBy"), byText(craftedBy, lang)),
      ...section(t("seo.entry.crafts"), byText(crafts, lang)),
      ...section(t("seo.entry.droppedBy"), byText(droppedBy, lang)),
      ...section(
        t("seo.entry.related"),
        relatedItems(inputs, item, lang).filter(
          (link) => ![...craftedBy, ...crafts].some((each) => each.href === link.href),
        ),
      ).map((related) => ({ ...related, repeated: true as const })),
    ],
  });
}

// Literal keys, so the translation checks see each one used.
function howText(t: TFunction, how: SourceHow, place: string): string {
  switch (how) {
    case "sold":
      return t("seo.item.how.sold", { place });
    case "found":
      return t("seo.item.how.found", { place });
    case "picked":
      return t("seo.item.how.picked", { place });
    case "may":
      return t("seo.item.how.may", { place });
    case "won":
      return t("seo.item.how.won", { place });
    case "random":
      return t("seo.item.how.random", { place });
  }
}

// The map at the spot, with the item's places drawn, as a search result opens it.
const SPOT_RESOLUTION = 0.5;
function spotHref(
  inputs: SeoInputs,
  lang: Locale,
  region: string,
  spot: SearchSpot,
  item: StringId,
) {
  const query = new URLSearchParams({ sel: spot.sel });
  if (spot.floor !== undefined) query.set("floor", spot.floor);
  if (spot.x !== undefined && spot.y !== undefined) {
    query.set("x", `${spot.x}`);
    query.set("y", `${spot.y}`);
    query.set("res", `${SPOT_RESOLUTION}`);
  }
  const param = itemParam(item);
  if (param !== undefined) query.set("item", `${param}`);
  return `${localePath(lang, `/${region}`, inputs.site)}?${query}`;
}

// Each region's places that give the item, named as search names them. A few, not every chest of a
// common one: the map shows them all.
const PLACES_MAX = 24;
function placeSections(inputs: SeoInputs, found: ItemSources, lang: Locale): Array<PageSection> {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const byRegion = new Map<number, Array<PageLink>>();
  for (const { spot, how } of found.sources) {
    const id = inputs.search.regions[spot.region];
    if (id === undefined) continue;
    const place = spotName(spot, strings, inputs.legend, t);
    const near = name(strings, spot.near);
    const text = howText(t, how, near === undefined ? place : t("seo.item.near", { place, near }));
    const links = byRegion.get(spot.region) ?? [];
    links.push({ href: spotHref(inputs, lang, id, spot, found.name), text });
    byRegion.set(spot.region, links);
  }
  return [...byRegion].flatMap(([at, all]) => {
    const region = inputs.entry.regions.find((each) => each.id === inputs.search.regions[at]);
    if (region === undefined) return [];
    const links = byText(all, lang);
    const heading = t("seo.item.placesIn", { region: seoRegionName(region, strings, lang) });
    const shown = links.slice(0, PLACES_MAX);
    return [
      {
        heading,
        links: shown,
        ...(shown.length === links.length
          ? {}
          : {
              text: t("seo.item.placesAll", {
                count: links.length,
                number: formatNumber(links.length, lang),
              }),
            }),
      },
    ];
  });
}

// The same set's other pieces, else the nearest levels of its category: a few, not the category.
const RELATED = 8;
function relatedItems(inputs: SeoInputs, item: SearchItem, lang: Locale): Array<PageLink> {
  const level = (each: SearchItem) => each.level ?? 0;
  const others = inputs.search.items.filter(
    (other) => other !== item && other.nameStringId !== item.nameStringId,
  );
  const set =
    item.setTag === undefined ? [] : others.filter((other) => other.setTag === item.setTag);
  const kin =
    set.length > 0 || item.category === undefined
      ? set
      : others
          .filter((other) => other.category === item.category)
          .toSorted((a, b) => Math.abs(level(a) - level(item)) - Math.abs(level(b) - level(item)));
  const links = kin.flatMap((other) => itemLink(inputs, lang, other.nameStringId) ?? []);
  return byText(links.slice(0, set.length > 0 ? RELATED * 2 : RELATED), lang);
}

// A type's index: every published entry, grouped by family or category, linked to its entry.
export function indexPage(inputs: SeoInputs, type: EntityType, lang: Locale): SeoPage {
  const t = i18next.getFixedT(lang);
  const strings = inputs.strings[lang];
  const groups = new Map<string, Array<PageLink>>();
  let count = 0;
  const add = (id: string, group: string, text: string) => {
    const address = publishedAddress(inputs, lang, type, id);
    if (address === undefined) return;
    const link = { href: entityPath(address, inputs.site), text };
    const links = groups.get(group);
    if (links === undefined) groups.set(group, [link]);
    else links.push(link);
    count++;
  };
  if (type === "bestiary") {
    for (const entry of inputs.bestiary.entries) {
      add(
        entry.id,
        monsterFamily(inputs, entry, lang) ?? t("seo.index.other"),
        entryName(entry, strings, t("monster.browse.unnamed")),
      );
    }
  } else {
    for (const item of inputs.search.items) {
      add(
        item.nameStringId,
        itemCategory(inputs, item, lang) || t("seo.index.other"),
        namedItemText(strings, item.nameStringId) ?? t("items.unnamed"),
      );
    }
  }
  const heading = t(`seo.index.${type}.heading`);
  return hubPage(
    inputs,
    lang,
    `/${type}`,
    heading,
    t(`seo.index.${type}.description`, { count, number: formatNumber(count, lang) }),
    {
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
    },
  );
}
