import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type RouterHistory,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import i18next from "i18next";
import { isLocale, type Locale } from "./i18n/locales.ts";
import { defaultLocale } from "./i18n/settings.ts";
import { NotFound, Pending, Root } from "./routes/Root.tsx";
import { DEFAULT_SITE, FALLBACK_REGION, type SiteConfig } from "./seo/site.ts";
import { siteRewrite } from "./seo/site-rewrite.ts";
import { RegionPending } from "./ui/RegionPending.tsx";
import { parseAtlasSearch, parseRegionSearch, type RegionSearch } from "./state/url.ts";

export interface DehydratedSeed {
  readonly seed: string;
}

export const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: lazyRouteComponent(() => import("./routes/Home.tsx"), "Home"),
});

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/about",
  component: lazyRouteComponent(() => import("./routes/About.tsx"), "About"),
});

// A published entity type's index: every entry, linked to the map with its entry open.
const bestiaryIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/bestiary",
  component: lazyRouteComponent(() => import("./routes/EntityIndex.tsx"), "BestiaryIndex"),
});

const itemsIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/items",
  component: lazyRouteComponent(() => import("./routes/EntityIndex.tsx"), "ItemsIndex"),
});

// The components page: every element and state the atlas draws, for review and the fidelity check.
// Not linked from the app; on demand, like the region page. The deployed build (`vite build --mode
// public`) leaves it out, while the tests and the fidelity check build it in.
// The mode is replaced at build time, so the public bundle has no Design chunk at all.
const designRoutes =
  import.meta.env.MODE === "public"
    ? []
    : [
        createRoute({
          getParentRoute: () => rootRoute,
          path: "/design",
          component: lazyRouteComponent(() => import("./routes/Design.tsx"), "Design"),
        }),
      ];

export const regionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$region",
  pendingComponent: RegionPending,
  pendingMs: 0,
  pendingMinMs: 0,
  remountDeps: ({ params }) => params.region,
  validateSearch: (input: Partial<RegionSearch> & SearchSchemaInput): RegionSearch =>
    parseRegionSearch(input),
  // The map loads on demand inside the route, in the browser only; the route's guide text renders
  // in the prerender too.
  component: lazyRouteComponent(() => import("./routes/RegionRoute.tsx"), "RegionRoute"),
});

export const routeTree = rootRoute.addChildren([
  homeRoute,
  aboutRoute,
  bestiaryIndexRoute,
  itemsIndexRoute,
  ...designRoutes,
  regionRoute,
]);

const currentLocale = (): Locale => {
  const language = i18next.resolvedLanguage ?? defaultLocale;
  return isLocale(language) ? language : defaultLocale;
};

export interface AppRouterOptions {
  readonly site?: SiteConfig;
  // The prerender's memory history; the browser's router reads the address bar.
  readonly history?: RouterHistory;
  // The language the address names, as the router reads it (src/seo/site-rewrite.ts).
  readonly onLocale?: (lang: Locale) => void;
  // TanStack's dehydration: what the prerender hands the browser's first render besides matches,
  // as JSON, since a page's structured data is not a type TanStack's serializer accepts.
  readonly dehydrate?: () => DehydratedSeed;
  readonly hydrate?: (data: DehydratedSeed) => void;
}

export const createAppRouter = (options: AppRouterOptions = {}) => {
  let shownPath: string | undefined;
  return createRouter({
    routeTree,
    parseSearch: parseAtlasSearch,
    // The public URL names the language and an entity's own path (src/seo/site-rewrite.ts).
    rewrite: siteRewrite(
      options.site ?? DEFAULT_SITE,
      FALLBACK_REGION,
      currentLocale,
      options.onLocale,
    ),
    defaultPendingComponent: Pending,
    ...(options.dehydrate === undefined ? {} : { dehydrate: options.dehydrate }),
    ...(options.hydrate === undefined ? {} : { hydrate: options.hydrate }),
    ...(options.history === undefined
      ? {
          // The same pathname keeps the scroll, so a camera or selection change does not jump the
          // page. Another page restores its own scroll. A second call for one location is skipped.
          scrollRestoration: ({
            location,
          }: {
            readonly location: { readonly pathname: string };
          }) => {
            const samePage = location.pathname === shownPath;
            shownPath = location.pathname;
            return !samePage;
          },
          // One stored scroll per page, not per history entry: every camera write is a new entry.
          getScrollRestorationKey: (location: { readonly pathname: string }) => location.pathname,
        }
      : { history: options.history }),
  });
};

// Every matched route's lazy chunk, loaded before a prerender or a hydration renders, so the first
// render never waits on a chunk.
export async function loadMatchedComponents(
  router: ReturnType<typeof createAppRouter>,
): Promise<void> {
  await Promise.all(
    router.state.matches.map((match) =>
      Promise.resolve(router.routesById[match.routeId].options.component?.preload?.()),
    ),
  );
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
