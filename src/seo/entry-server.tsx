// The prerender's entry, built by `vite build --ssr` and run in Node by tools/prerender.ts, which
// installs a `fetch` that reads the built files.
import { setImmediate } from "node:timers/promises";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { createMemoryHistory, RouterContextProvider } from "@tanstack/react-router";
import { attachRouterServerSsrUtils } from "@tanstack/react-router/ssr/server";
import { Option, Schema } from "effect";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import i18next from "i18next";
import { StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";
import { App } from "../App.tsx";
import {
  activeLocaleAtom,
  entryAtom,
  questsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { namedItemText, regionName } from "../data/names.ts";
import {
  AtlasEntry,
  BestiaryFile,
  ItemCatalogFile,
  LocaleTag,
  LegendFile,
  LootFile,
  RegionId,
  SearchFile,
  StringsFile,
  WorldViewFile,
  type QuestId,
} from "../data/schema.ts";
import { overlayGameUi } from "../i18n/game-ui.ts";
import { i18nReady } from "../i18n/i18n.ts";
import type { Locale } from "../i18n/locales.ts";
import { locales } from "../i18n/settings.ts";
import { OpenItem } from "../items/open-item.ts";
import { entryName } from "../monsters/model.ts";
import { OpenQuest } from "../quests/open-quest.ts";
import { createAppRouter, loadMatchedComponents } from "../router.tsx";
import { ShortcutsProvider } from "../shortcuts/ShortcutsProvider.tsx";
import { GameUiProvider } from "../ui/gameUi.tsx";
import {
  aboutPage,
  homePage,
  indexPage,
  itemPage,
  monsterPage,
  regionPage,
  type SeoInputs,
} from "./build-pages.ts";
import { ItemDialog } from "../items/ItemDialog.tsx";
import { MonsterEntry } from "../monsters/full/MonsterEntry.tsx";
import { EntryDialog, type EntryActions } from "./EntryDialog.tsx";
import { publishedSlugsAtom } from "./entity-keys.ts";
import { seedAtom, siteAtom } from "./page-atoms.ts";
import type { PageBody, PageSeed, SeoPage } from "./page-data.ts";
import { rememberEntityRegion } from "./site-rewrite.ts";
import {
  entityKey,
  entityPath,
  localePath,
  parseEntityPath,
  publishedTypes,
  type EntityType,
  type SiteConfig,
} from "./site.ts";
import { assignSlugs, type SlugBook } from "./slugs.ts";

type ReadJson = (path: string) => unknown;

const decode = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
): S["Type"] => Schema.decodeUnknownSync(schema)(value);

const merged = (
  base: StringsFile,
  ...files: ReadonlyArray<StringsFile | undefined>
): StringsFile => ({
  ...base,
  strings: Object.assign({}, base.strings, ...files.map((file) => file?.strings ?? {})),
});

const toLocaleTag = Schema.decodeSync(LocaleTag);

interface Loaded {
  readonly inputs: SeoInputs;
  // The slug book with this extract's entries assigned (src/seo/slugs.ts).
  readonly book: SlugBook;
}

export async function loadInputs(
  read: ReadJson,
  origin: string,
  site: SiteConfig,
  previous: SlugBook,
): Promise<Loaded> {
  await i18nReady;
  const entry = decode(AtlasEntry, read("atlas.json"));
  const languages = locales.filter((lang) => entry.locales.some((each) => each.tag === lang));
  const optional = (file: string | undefined) =>
    file === undefined ? undefined : decode(StringsFile, read(file));
  const strings = Object.fromEntries(
    languages.map((lang) => {
      const files = entry.locales.find((locale) => locale.tag === lang);
      if (files === undefined) throw new Error(`No strings for ${lang}`);
      const main = decode(StringsFile, read(files.strings));
      return [lang, merged(main, optional(files.itemStrings), optional(files.bestiaryStrings))];
    }),
  ) as Record<Locale, StringsFile>;
  // The interface reads game UI words from the strings file, as the browser's locale switch does.
  for (const lang of languages) {
    await i18next.loadLanguages(lang);
    const files = entry.locales.find((locale) => locale.tag === lang);
    if (lang !== "en" && files !== undefined)
      overlayGameUi(i18next, lang, decode(StringsFile, read(files.strings)));
  }
  if (entry.bestiary === undefined || entry.search === undefined || entry.itemCatalog === undefined)
    throw new Error("The extract has no bestiary, search or item catalogue");
  const english = strings.en;
  const search = decode(SearchFile, read(entry.search));
  const bestiary = decode(BestiaryFile, read(entry.bestiary));
  const book: SlugBook = {
    bestiary: assignSlugs(
      bestiary.entries.map((each) => ({
        id: each.id,
        name: entryName(each, english),
        fallback: each.tag,
      })),
      previous.bestiary,
    ),
    items: assignSlugs(
      search.items.map((item) => ({
        id: item.nameStringId,
        name: namedItemText(english, item.nameStringId) ?? "",
      })),
      previous.items,
    ),
  };
  const current = (type: EntityType, ids: ReadonlyArray<string>) =>
    new Map(ids.flatMap((id) => (book[type][id] === undefined ? [] : [[id, book[type][id].slug]])));
  return {
    book,
    inputs: {
      origin,
      site,
      entry,
      search,
      bestiary,
      catalog: decode(ItemCatalogFile, read(entry.itemCatalog)),
      loot: entry.loot === undefined ? undefined : decode(LootFile, read(entry.loot)),
      legend: decode(LegendFile, read(entry.legend)),
      strings,
      languages,
      slugs: {
        bestiary: current(
          "bestiary",
          bestiary.entries.map((each) => each.id),
        ),
        items: current(
          "items",
          search.items.map((item) => item.nameStringId),
        ),
      },
    },
  };
}

interface Hub {
  readonly page: SeoPage;
  readonly seed: PageSeed;
}

const hub = (page: SeoPage, seed: PageSeed = {}): Hub => ({ page, seed: { ...seed, page } });

// Every hub in every published language: Home, About, the regions with their guides, and each
// published type's index.
export function hubPages(inputs: SeoInputs, read: ReadJson): ReadonlyArray<Hub> {
  const world =
    inputs.entry.worldView === undefined
      ? undefined
      : decode(WorldViewFile, read(inputs.entry.worldView));
  return inputs.languages.flatMap((lang): ReadonlyArray<Hub> => [
    hub(homePage(inputs, lang), {
      home: homeSeed(inputs, lang, world),
      build: inputs.entry.gameBuild,
    }),
    hub(aboutPage(inputs, lang), { build: inputs.entry.gameBuild }),
    ...inputs.entry.regions.map((region) =>
      hub(regionPage(inputs, region.id, lang), {
        region: region.id,
        regionName: regionName(region, inputs.strings[lang]),
      }),
    ),
    ...publishedTypes(inputs.site).map((type) => hub(indexPage(inputs, type, lang))),
  ]);
}

// The world view's first render reads the entry, the world view file and its region names before
// the app's own files load; the same in the prerender and the browser.
function homeSeed(inputs: SeoInputs, lang: Locale, world: WorldViewFile | undefined) {
  const strings = inputs.strings[lang];
  const ids = new Set([
    ...inputs.entry.regions.flatMap((region) => region.nameStringIds),
    ...(world?.hubs.flatMap((hub) => (hub.nameStringId === undefined ? [] : [hub.nameStringId])) ??
      []),
  ]);
  return {
    entry: inputs.entry,
    world,
    strings: {
      ...strings,
      strings: Object.fromEntries(
        [...ids].flatMap((id) => {
          const text = strings.strings[id];
          return text === undefined ? [] : [[id, text]];
        }),
      ),
    },
  };
}

// Every published entity's page in every published language, its head and the region behind it.
export function entityPages(inputs: SeoInputs): ReadonlyArray<SeoPage> {
  const types = publishedTypes(inputs.site);
  return inputs.languages.flatMap((lang) => [
    ...(types.includes("bestiary")
      ? inputs.bestiary.entries.map((entry) => monsterPage(inputs, entry, lang))
      : []),
    ...(types.includes("items")
      ? inputs.search.items.map((item) => itemPage(inputs, item, lang))
      : []),
  ]);
}

interface Rendered {
  // React's markup for the root, and TanStack's dehydration scripts.
  readonly root: string;
  readonly scripts: string;
}

const tagHtml = (tag: {
  readonly tag: string;
  readonly attrs?: Record<string, unknown> | undefined;
  readonly children?: string | undefined;
}): string => {
  const attrs = Object.entries(tag.attrs ?? {})
    .filter(([, value]) => value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${String(value)}"`))
    .join("");
  return `<${tag.tag}${attrs}>${tag.children ?? ""}</${tag.tag}>`;
};

async function switchLanguage(lang: Locale): Promise<void> {
  if (i18next.language !== lang) await i18next.changeLanguage(lang);
}

const siteRegistry = (site: SiteConfig, seed: PageSeed, lang: Locale) =>
  AtomRegistry.make({
    initialValues: [
      [siteAtom, site],
      [seedAtom, seed],
      [activeLocaleAtom, toLocaleTag(lang)],
    ],
  });

// One route through the app's own router, as the browser renders it, with TanStack's server
// utilities attached: they dehydrate the matches and `seed` for `RouterClient` to pick up.
async function renderRoute(
  url: string,
  lang: Locale,
  site: SiteConfig,
  seed: PageSeed,
): Promise<Rendered> {
  await switchLanguage(lang);
  const registry = siteRegistry(site, seed, lang);
  const router = createAppRouter({
    site,
    history: createMemoryHistory({ initialEntries: [url] }),
    dehydrate: () => ({ seed: JSON.stringify(seed) }),
  });
  attachRouterServerSsrUtils({ router, manifest: undefined });
  try {
    await router.load();
    await loadMatchedComponents(router);
    await router.serverSsr?.dehydrate();
    const { prelude } = await prerenderToNodeStream(
      <StrictMode>
        <App router={router} registry={registry} />
      </StrictMode>,
      // A boundary larger than this (12,800 bytes by default) is written out of line behind its
      // fallback, which a crawler without JavaScript reads as "Loading…"; one page is one piece.
      {
        progressiveChunkSize: Number.POSITIVE_INFINITY,
        onError(error) {
          throw error;
        },
      },
    );
    prelude.setEncoding("utf8");
    let root = "";
    for await (const chunk of prelude) root += chunk;
    const tags = router.serverSsr?.takeInitialHydrationScriptTags();
    router.serverSsr?.setRenderFinished();
    if (tags === undefined) throw new Error(`No hydration data for ${url}`);
    return { root, scripts: [...tags.before, tags.boundary].map(tagHtml).join("") };
  } finally {
    router.serverSsr?.cleanup();
    registry.dispose();
  }
}

export const renderHub = (hub: Hub, site: SiteConfig): Promise<Rendered> =>
  renderRoute(hub.page.path, hub.page.head.lang, site, hub.seed);

export function notFoundTitle(lang: Locale): string {
  const t = i18next.getFixedT(lang);
  return t("app.pageTitle", { place: t("notFound.message"), app: t("app.title") });
}

// The app's own not-found page, in one language: the host's answer to an address without a page.
export const renderNotFound = (lang: Locale, site: SiteConfig): Promise<Rendered> =>
  renderRoute(localePath(lang, "/atlas-missing/page", site), lang, site, {});

const FRAME_SLUG = "atlas-frame";

// The app behind an open entry over one region's map, in one language: the Worker's frame. Any
// entry may fill it, as the app's first render behind an entry does not depend on which.
export function renderFrame(lang: Locale, region: string, site: SiteConfig): Promise<Rendered> {
  const key = entityKey("bestiary", FRAME_SLUG);
  rememberEntityRegion(key, region);
  return renderRoute(entityPath({ lang, type: "bestiary", slug: FRAME_SLUG }, site), lang, site, {
    region,
  });
}

const nothing = () => {};
const NO_ACTIONS: EntryActions = {
  opener: undefined,
  onMonsterMap: nothing,
  onItemFit: nothing,
  onOpenItem: nothing,
  onRegion: nothing,
  onFollow: nothing,
  onClose: nothing,
};

// The entry dialog with what the region page gives it: item lines and the quests of the region's
// journal are links, as they are once the app's dialog replaces this one.
function ServerEntry(props: {
  readonly entity: string;
  readonly region: RegionId;
  readonly body: PageBody | undefined;
}): ReactNode {
  const locale = useAtomValue(activeLocaleAtom);
  const strings = successOf(useDataAtom(stringsAtom(locale)));
  const entry = successOf(useDataAtom(entryAtom));
  const quests = successOf(useDataAtom(questsAtom(props.region)));
  const questOpener = (id: QuestId) =>
    quests?.quests.some((each) => each.id === id) === true ? nothing : undefined;
  return (
    <GameUiProvider>
      <ShortcutsProvider>
        <OpenItem value={nothing}>
          <OpenQuest value={questOpener}>
            <EntryDialog
              Item={ItemDialog}
              Entry={MonsterEntry}
              entity={props.entity}
              region={props.region}
              regions={entry?.regions ?? []}
              strings={strings}
              actions={NO_ACTIONS}
              body={props.body}
            />
          </OpenQuest>
        </OpenItem>
      </ShortcutsProvider>
    </GameUiProvider>
  );
}

// Requests the renders start: a render that started none read only loaded data.
let requests = 0;
const inflight = new Set<Promise<unknown>>();

export function trackRequest<T>(request: Promise<T>): Promise<T> {
  requests++;
  inflight.add(request);
  void request.finally(() => inflight.delete(request)).catch(nothing);
  return request;
}

const settle = async () => {
  while (inflight.size > 0) await Promise.allSettled([...inflight]);
  // Effect schedules work with setImmediate in Node. Timers can cost a full Windows clock tick per turn.
  for (let turn = 0; turn < 5; turn++) await setImmediate();
};

// A registry for one language's entries: every atom a render reads stays mounted, so the data
// loads once and each later render finds it.
function entryRegistry(site: SiteConfig, lang: Locale, slugs: SeoInputs["slugs"]) {
  const published = {
    bestiary: Object.fromEntries(slugs.bestiary),
    items: Object.fromEntries(slugs.items),
  };
  const registry = AtomRegistry.make({
    initialValues: [
      [siteAtom, site],
      [activeLocaleAtom, toLocaleTag(lang)],
      [publishedSlugsAtom, AsyncResult.success(published), { skipInitialRun: true }],
    ],
  });
  const mounted = new Set<Atom.Atom<unknown>>();
  const get = <A,>(atom: Atom.Atom<A>): A => {
    if (!mounted.has(atom)) {
      mounted.add(atom);
      registry.mount(atom);
    }
    return registry.get(atom);
  };
  return new Proxy(registry, {
    get: (target, key) => {
      if (key === "get") return get;
      const value: unknown = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

interface EntryRenderer {
  render(page: SeoPage): Promise<string>;
  dispose(): void;
}

// The same entry dialog component the app shows, rendered once its data has loaded: the markup an
// entry's page carries outside the app's root (src/seo/page-html.ts).
export async function entryRenderer(
  lang: Locale,
  site: SiteConfig,
  slugs: SeoInputs["slugs"],
): Promise<EntryRenderer> {
  await switchLanguage(lang);
  const registry = entryRegistry(site, lang, slugs);
  const router = createAppRouter({
    site,
    history: createMemoryHistory({ initialEntries: [localePath(lang, "/", site)] }),
  });
  await router.load();
  return {
    async render(page) {
      await switchLanguage(lang);
      const address = parseEntityPath(page.path, site);
      if (address === undefined) throw new Error(`Invalid entity path ${page.path}`);
      const region = Option.getOrUndefined(Schema.decodeUnknownOption(RegionId)(page.map));
      if (region === undefined) throw new Error(`No map behind ${page.path}`);
      const element = (
        <RegistryContext.Provider value={registry}>
          <RouterContextProvider router={router}>
            <ServerEntry
              entity={entityKey(address.type, address.slug)}
              region={region}
              body={page.body}
            />
          </RouterContextProvider>
        </RegistryContext.Provider>
      );
      // Done once a render, and the turns after it, start no request and it matches the render
      // before: atoms start their requests and publish their results on later turns.
      let previous: string | undefined;
      for (let pass = 0; pass < 30; pass++) {
        const before = requests;
        const html = renderToString(element);
        await settle();
        if (html === previous && requests === before) {
          if (!/<h1\b/u.test(html))
            throw new Error(
              `The entry for ${page.path} did not render: ${html.replaceAll(/<[^>]*>/gu, " ").slice(0, 300)}`,
            );
          return html;
        }
        previous = html;
      }
      throw new Error(`The entry for ${page.path} kept loading`);
    },
    dispose: () => registry.dispose(),
  };
}
