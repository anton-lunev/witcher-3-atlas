import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { NotFound, Pending, Root } from "./routes/Root.tsx";
import { parseRegionSearch, type RegionSearch } from "./state/url.ts";
import { loadPanelSheet } from "./ui/panel-sheet-loader.ts";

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
  remountDeps: ({ params }) => params.region,
  validateSearch: (input: Partial<RegionSearch> & SearchSchemaInput): RegionSearch =>
    parseRegionSearch(input),
  // On demand: the region page brings OpenLayers, which the home page does not need. Below 64 rem
  // the bottom-sheet drawer loads alongside it, so desktop never fetches the drawer.
  component: lazyRouteComponent(async () => {
    const [region] = await Promise.all([
      import("./routes/Region.tsx"),
      typeof matchMedia === "function" && matchMedia("(width < 64rem)").matches
        ? loadPanelSheet()
        : undefined,
    ]);
    return region;
  }, "Region"),
});

export const routeTree = rootRoute.addChildren([
  homeRoute,
  aboutRoute,
  ...designRoutes,
  regionRoute,
]);

export const createAppRouter = () => {
  let shownPath: string | undefined;
  return createRouter({
    routeTree,
    defaultPendingComponent: Pending,
    // The same pathname keeps the scroll, so a camera or selection change does not jump the page.
    // Another page restores its own scroll. A second call for one location is skipped.
    scrollRestoration: ({ location }) => {
      const samePage = location.pathname === shownPath;
      shownPath = location.pathname;
      return !samePage;
    },
    // One stored scroll per page, not per history entry: every camera write is a new entry.
    getScrollRestorationKey: (location) => location.pathname,
  });
};

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
