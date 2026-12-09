import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { About } from "./routes/About.tsx";
import { Home } from "./routes/Home.tsx";
import { NotFound, Pending, Root } from "./routes/Root.tsx";
import { parseRegionSearch, type RegionSearch } from "./state/url.ts";

export const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/about",
  component: About,
});

// The components page: every element and state the atlas draws, for review and the fidelity check.
// Not linked from the app; on demand, like the region page.
const designRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/design",
  component: lazyRouteComponent(() => import("./routes/Design.tsx"), "Design"),
});

export const regionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$region",
  validateSearch: (input: Partial<RegionSearch> & SearchSchemaInput): RegionSearch =>
    parseRegionSearch(input),
  // On demand: the region page brings OpenLayers, which the home page does not need.
  component: lazyRouteComponent(() => import("./routes/Region.tsx"), "Region"),
});

export const routeTree = rootRoute.addChildren([homeRoute, aboutRoute, designRoute, regionRoute]);

export const createAppRouter = () => createRouter({ routeTree, defaultPendingComponent: Pending });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
